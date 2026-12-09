import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isMode } from '../../web/lib.js';
import { blockedNames } from '../../web/share-model.js';
import { scrubShare } from '../../web/safety.js';
import { writeAtomic } from '../atomic.js';
import { revealFile } from '../reveal.js';
import { createDare } from './dare.js';
import { applyRetention, readRetention } from './settings.js';
import { readNarration, readPrefs, writePrefs } from './store.js';

const WEB_DIR = fileURLToPath(new URL('../../web/', import.meta.url));
const MAX_JSON_BYTES = 4096;
const MAX_POST_BYTES = 16 * 1024;
const MAX_PNG_BYTES = 3 * 1024 * 1024;
const CARD_SIZE = { width: 1080, height: 1920 };
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const GIVE_UP_EXTRA = 1024 * 1024; // this far past a limit, stop listening and hang up

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
};

// Nothing may load from anywhere but this server, and nothing is ever embedded.
const SECURITY_HEADERS = {
  'content-security-policy':
    "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'cache-control': 'no-store',
};

/** Only the files in web/, found by exact name, so no request can reach anywhere else. */
function loadStaticFiles() {
  const files = new Map();
  for (const name of fs.readdirSync(WEB_DIR)) {
    const type = TYPES[path.extname(name)];
    if (type) files.set(name === 'index.html' ? '/' : `/${name}`, { file: path.join(WEB_DIR, name), type });
  }
  return files;
}

function send(response, status, type, body) {
  response.writeHead(status, { ...SECURITY_HEADERS, 'content-type': type });
  response.end(body);
}

const sendJson = (response, status, data) => send(response, status, 'application/json', JSON.stringify(data));

function sameToken(given, expected) {
  const a = Buffer.from(String(given ?? ''));
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/** The body, or null when it is larger than the limit (the rest is read and thrown away). */
function readBody(request, limit) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    request.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit + GIVE_UP_EXTRA) request.destroy();
      else if (size <= limit) chunks.push(chunk);
    });
    request.on('end', () => resolve(size > limit ? null : Buffer.concat(chunks)));
    request.on('error', reject);
  });
}

/** A PNG of exactly the card's size, or a reason it is not. */
function pngProblem(bytes) {
  if (bytes.length < 33 || !bytes.subarray(0, 8).equals(PNG_SIGNATURE)) return 'not a PNG image';
  const width = bytes.readUInt32BE(16);
  const height = bytes.readUInt32BE(20);
  return width === CARD_SIZE.width && height === CARD_SIZE.height ? null : `the card must be ${CARD_SIZE.width} × ${CARD_SIZE.height}`;
}

/**
 * Serves the deck on this machine only.
 * configDir is Claude Code's own data folder. Without it the "keep my sessions longer" switch is off,
 * so nothing outside the wrapped folder can ever be written by accident.
 * @param {{stats: object, mode?: string, outDir: string, port?: number, configDir?: string}} options
 */
export async function startServer({ stats, mode = 'celebrate', outDir, port = 0, reveal = revealFile, configDir, roll }) {
  if (!isMode(mode)) throw new Error(`Unknown mode: ${mode}`);
  const token = crypto.randomBytes(24).toString('hex');
  const files = loadStaticFiles();
  let origin = '';

  const dare = createDare({ outDir, roll });
  const cardFile = (exportMode) => path.join(outDir, 'cards', `claudify-wrapped-${stats.year}-${exportMode}.png`);
  const postFile = (exportMode) => path.join(outDir, 'posts', `claudify-wrapped-${stats.year}-${exportMode}.txt`);

  /** The JSON in a request body, or null after sending the reason it could not be read. */
  function parseJson(response, body) {
    if (body === null) {
      sendJson(response, 413, { error: 'too large' });
      return null;
    }
    try {
      return { value: JSON.parse(body.toString('utf8')) };
    } catch {
      sendJson(response, 400, { error: 'invalid JSON' });
      return null;
    }
  }

  async function handleApi(request, response, pathname) {
    if (!sameToken(request.headers['x-claudify-token'], token)) return sendJson(response, 401, { error: 'token required' });

    if (request.method === 'GET') {
      if (pathname === '/api/session') return sendJson(response, 200, { mode, features: { retention: Boolean(configDir) } });
      if (pathname === '/api/dare') return sendJson(response, 200, dare.status());
      if (pathname === '/api/retention') return configDir ? sendJson(response, 200, readRetention(configDir)) : sendJson(response, 404, { error: 'not available' });
      if (pathname === '/api/stats') return sendJson(response, 200, stats);
      if (pathname === '/api/prefs') return sendJson(response, 200, readPrefs(outDir));
      if (pathname === '/api/narration') return sendJson(response, 200, readNarration(outDir));
      return sendJson(response, 404, { error: 'not found' });
    }
    if (request.method !== 'POST') return sendJson(response, 405, { error: 'method not allowed' });

    // A page on another site must not be able to write here, even with a guessed token.
    const site = request.headers['sec-fetch-site'];
    if ((request.headers.origin && request.headers.origin !== origin) || (site && site !== 'same-origin')) {
      return sendJson(response, 403, { error: 'wrong origin' });
    }
    const type = String(request.headers['content-type']);
    const wantsJson = ['/api/prefs', '/api/export/post', '/api/reveal', '/api/dare/start', '/api/dare/opened', '/api/retention'].includes(pathname);
    const darePermission = request.headers['x-claudify-dare'] === 'yes';

    if (pathname === '/api/export/card') {
      const bytes = await readBody(request, MAX_PNG_BYTES).catch(() => null);
      const exportMode = new URL(request.url, 'http://placeholder').searchParams.get('mode');
      if (bytes === null) return sendJson(response, 413, { error: 'too large' });
      if (!isMode(exportMode)) return sendJson(response, 400, { error: 'unknown mode' });
      if (exportMode === 'dare') {
        // The card is unseen on purpose: it needs the dare, not a "checked it" box.
        if (!dare.started() || !darePermission) return sendJson(response, 403, { error: 'type I DARE first' });
      } else if (request.headers['x-claudify-confirmed'] !== 'yes') {
        // Nothing is saved until the person has confirmed they checked the card.
        return sendJson(response, 403, { error: 'check the card first' });
      }
      if (!type.startsWith('image/png')) return sendJson(response, 415, { error: 'send a PNG' });
      const problem = pngProblem(bytes);
      if (problem) return sendJson(response, 400, { error: problem });
      writeAtomic(cardFile(exportMode), bytes);
      if (exportMode === 'dare') dare.markCardSaved();
      return sendJson(response, 200, { path: cardFile(exportMode) });
    }

    if (!wantsJson) return sendJson(response, 404, { error: 'not found' });
    if (!type.startsWith('application/json')) return sendJson(response, 415, { error: 'send JSON' });
    const limit = pathname === '/api/export/post' ? MAX_POST_BYTES : MAX_JSON_BYTES;
    const parsed = parseJson(response, await readBody(request, limit).catch(() => null));
    if (parsed === null) return undefined;
    const body = parsed.value;

    if (pathname === '/api/prefs') {
      const saved = writePrefs(outDir, body);
      return saved ? sendJson(response, 200, saved) : sendJson(response, 400, { error: 'invalid value' });
    }

    if (pathname === '/api/dare/start') {
      const voice = dare.start(body?.phrase);
      return voice ? sendJson(response, 200, { voice }) : sendJson(response, 400, { error: 'type exactly I DARE to continue' });
    }
    if (pathname === '/api/dare/opened') {
      // "I posted it" works only after the card was saved and the post handed over.
      return dare.open() ? sendJson(response, 200, { ok: true }) : sendJson(response, 403, { error: 'post it first' });
    }

    if (pathname === '/api/retention') {
      if (!configDir) return sendJson(response, 404, { error: 'not available' });
      if (body?.confirm !== true) return sendJson(response, 403, { error: 'say yes first' });
      const result = applyRetention(configDir, path.join(outDir, 'backups'));
      return result.problem ? sendJson(response, 409, { error: result.problem }) : sendJson(response, 200, result);
    }

    if (!isMode(body?.mode)) return sendJson(response, 400, { error: 'unknown mode' });

    if (pathname === '/api/export/post' && body.mode === 'dare') {
      if (!dare.started() || !darePermission) return sendJson(response, 403, { error: 'type I DARE first' });
      const chosen = dare.postText();
      if (chosen.problem) return sendJson(response, 409, { error: chosen.problem });
      // Strictest settings: every private name is blocked, whatever was allowed on the share screen.
      const { text, removed } = scrubShare(chosen.text, blockedNames(stats, new Set()));
      if (!text) return sendJson(response, 409, { error: 'the post is empty' });
      writeAtomic(postFile('dare'), `${text}\n`);
      dare.markPosted();
      return sendJson(response, 200, { path: postFile('dare'), text, removed });
    }

    if (pathname === '/api/export/post') {
      if (body.confirmed !== true) return sendJson(response, 403, { error: 'check the post first' });
      if (typeof body.text !== 'string' || body.text.length > 4000) return sendJson(response, 400, { error: 'invalid post' });
      // Only names that really are on the private list can be allowed back in.
      const allowed = new Set((Array.isArray(body.allow) ? body.allow : []).filter((name) => stats.privateNames.includes(name)));
      const { text, removed } = scrubShare(body.text, blockedNames(stats, allowed));
      if (!text) return sendJson(response, 400, { error: 'the post is empty' });
      writeAtomic(postFile(body.mode), `${text}\n`);
      return sendJson(response, 200, { path: postFile(body.mode), text, removed });
    }

    if (pathname === '/api/reveal') {
      if (body.mode === 'dare' && !dare.started()) return sendJson(response, 403, { error: 'type I DARE first' });
      const file = cardFile(body.mode);
      if (!fs.existsSync(file)) return sendJson(response, 404, { error: 'save the card first' });
      reveal(file);
      return sendJson(response, 200, { ok: true });
    }
    return sendJson(response, 404, { error: 'not found' });
  }

  const server = http.createServer(async (request, response) => {
    try {
      const { pathname } = new URL(request.url, 'http://placeholder');
      // Refuses requests addressed to any other name: blocks DNS rebinding.
      const allowedHosts = [`127.0.0.1:${server.address().port}`, `localhost:${server.address().port}`];
      if (!allowedHosts.includes(request.headers.host)) return send(response, 421, 'text/plain', 'Wrong host');
      if (pathname.startsWith('/api/')) return await handleApi(request, response, pathname);
      if (request.method !== 'GET' && request.method !== 'HEAD') return send(response, 405, 'text/plain', 'Method not allowed');
      const found = files.get(pathname);
      if (!found) return send(response, 404, 'text/plain', 'Not found');
      return send(response, 200, found.type, fs.readFileSync(found.file));
    } catch {
      return send(response, 500, 'text/plain', 'Something went wrong');
    }
  });

  // 127.0.0.1 only: other computers on the network cannot reach this.
  await new Promise((resolve, reject) => server.once('error', reject).listen(port, '127.0.0.1', resolve));
  const actual = server.address().port;
  origin = `http://127.0.0.1:${actual}`;

  return {
    port: actual,
    origin,
    token,
    // The token travels in the fragment, which browsers never send to a server.
    url: `${origin}/#${token}`,
    close: () => new Promise((resolve) => { server.close(resolve); server.closeAllConnections(); }),
  };
}

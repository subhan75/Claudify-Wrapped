import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { openBrowser } from '../../src/open-browser.js';
import { buildFacts } from '../../src/narrate/facts.js';
import { startServer } from '../../src/server/index.js';
import { fullStats } from '../helpers/decks.js';
import { fullDraft } from '../helpers/narration.js';
import { makeHome } from '../helpers/temp.js';

const stats = fullStats();

async function serve(t, options = {}) {
  const outDir = path.join(makeHome(t), 'wrapped');
  const server = await startServer({ stats, outDir, ...options });
  t.after(() => server.close());
  const call = (pathname, { token = server.token, headers = {}, ...init } = {}) =>
    fetch(`${server.origin}${pathname}`, { ...init, headers: { ...(token ? { 'x-claudify-token': token } : {}), ...headers } });
  return { server, outDir, call };
}

const post = (call, body, extra = {}) =>
  call('/api/prefs', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), ...extra });

/** A request with its own Host header, which fetch does not allow. */
const rawGet = (port, host, pathname = '/') =>
  new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port, path: pathname, headers: { host } }, (res) => {
      res.resume();
      res.on('end', () => resolve(res.statusCode));
    }).on('error', reject);
  });

test('it listens on this machine only', async (t) => {
  const { server } = await serve(t);
  assert.match(server.origin, /^http:\/\/127\.0\.0\.1:\d+$/);
  const external = Object.values(os.networkInterfaces()).flat().find((i) => i.family === 'IPv4' && !i.internal);
  if (external) {
    const refused = await new Promise((resolve) => {
      net.connect({ host: external.address, port: server.port })
        .once('connect', function onConnect() { this.destroy(); resolve(false); })
        .once('error', () => resolve(true));
    });
    assert.ok(refused, 'another computer could connect');
  }
});

test('the page and its files are served with strict headers', async (t) => {
  const { call } = await serve(t);
  const page = await call('/', { token: null });
  assert.equal(page.status, 200);
  assert.match(await page.text(), /<title>Claudify Wrapped<\/title>/);
  assert.match(page.headers.get('content-security-policy'), /default-src 'none'/);
  assert.match(page.headers.get('content-security-policy'), /frame-ancestors 'none'/);
  assert.equal(page.headers.get('x-content-type-options'), 'nosniff');
  assert.match((await call('/app.js', { token: null })).headers.get('content-type'), /javascript/);
});

test('data is only given to the page that holds the token', async (t) => {
  const { call } = await serve(t);
  for (const pathname of ['/api/stats', '/api/session', '/api/prefs', '/api/narration']) {
    assert.equal((await call(pathname, { token: null })).status, 401, `${pathname} without a token`);
    assert.equal((await call(pathname, { token: 'wrong' })).status, 401, `${pathname} with a wrong token`);
    assert.equal((await call(pathname)).status, 200, `${pathname} with the token`);
  }
  assert.deepEqual(await (await call('/api/stats')).json(), JSON.parse(JSON.stringify(stats)));
});

test('writes are refused without the token, and nothing is saved', async (t) => {
  const { call, outDir } = await serve(t);
  assert.equal((await post(call, { planPrice: 20 }, { token: null })).status, 401);
  assert.equal((await post(call, { planPrice: 20 }, { token: 'guess' })).status, 401);
  assert.ok(!fs.existsSync(path.join(outDir, 'prefs.json')));
});

test('a valid write is saved and survives a restart', async (t) => {
  const { call, outDir } = await serve(t);
  assert.deepEqual(await (await post(call, { planPrice: 200 })).json(), { planPrice: 200 });
  const again = await startServer({ stats, outDir });
  t.after(() => again.close());
  const response = await fetch(`${again.origin}/api/prefs`, { headers: { 'x-claudify-token': again.token } });
  assert.deepEqual(await response.json(), { planPrice: 200 });
});

test('bad writes are rejected', async (t) => {
  const { call, outDir, server } = await serve(t);
  for (const bad of [{ planPrice: -5 }, { planPrice: 0 }, { planPrice: '20' }, { planPrice: 1e9 }, { planPrice: null }, {}, [], 'x']) {
    assert.equal((await post(call, bad)).status, 400, JSON.stringify(bad));
  }
  assert.equal((await call('/api/prefs', { method: 'POST', body: '{ nope', headers: { 'content-type': 'application/json' } })).status, 400);
  assert.equal((await call('/api/prefs', { method: 'POST', body: '{"planPrice":20}', headers: { 'content-type': 'text/plain' } })).status, 415);
  assert.equal((await post(call, { planPrice: 20, pad: 'x'.repeat(10_000) })).status, 413);
  assert.equal((await post(call, { planPrice: 20 }, { headers: { 'content-type': 'application/json', origin: 'https://evil.example' } })).status, 403);
  assert.equal((await post(call, { planPrice: 20 }, { headers: { 'content-type': 'application/json', 'sec-fetch-site': 'cross-site' } })).status, 403);
  assert.equal((await call('/api/prefs', { method: 'PUT' })).status, 405);
  assert.equal((await call('/api/stats', { method: 'DELETE' })).status, 405);
  assert.ok(!fs.existsSync(path.join(outDir, 'prefs.json')), 'no bad write reached the disk');
  assert.equal((await post(call, { planPrice: 20 }, { headers: { 'content-type': 'application/json', origin: server.origin } })).status, 200);
});

test('requests addressed to any other name are refused', async (t) => {
  const { server } = await serve(t);
  assert.equal(await rawGet(server.port, `127.0.0.1:${server.port}`), 200);
  assert.equal(await rawGet(server.port, `localhost:${server.port}`), 200);
  assert.equal(await rawGet(server.port, `attacker.example:${server.port}`), 421);
  assert.equal(await rawGet(server.port, 'attacker.example'), 421);
});

test('only the files in web/ can be fetched', async (t) => {
  const { call } = await serve(t);
  for (const pathname of ['/../package.json', '/%2e%2e/package.json', '/web/../src/cli.js', '/..%2fpackage.json', '/package.json', '/src/cli.js', '/store.js', '/node_modules/playwright-core/package.json', '//etc/passwd']) {
    assert.equal((await call(pathname, { token: null })).status, 404, pathname);
  }
});

test('narration is pending, then partial, then ready, and Dare lines never reach the page', async (t) => {
  const { call, outDir } = await serve(t);
  const narration = async () => (await call('/api/narration')).json();
  assert.deepEqual(await narration(), { status: 'pending' });

  const facts = buildFacts(stats);
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, 'facts.json'), JSON.stringify(facts));
  assert.deepEqual(await narration(), { status: 'pending' });

  const draft = fullDraft(facts);
  const partial = { shared: draft.shared, celebrate: { day: draft.celebrate.day } };
  fs.writeFileSync(path.join(outDir, 'narration.json'), JSON.stringify(partial));
  assert.deepEqual(await narration(), { status: 'partial', ...partial });

  fs.writeFileSync(path.join(outDir, 'narration.json'), JSON.stringify({ version: 1, ...draft, templated: ['roast.day'] }));
  const ready = await narration();
  assert.equal(ready.status, 'ready');
  assert.equal(ready.celebrate.day, draft.celebrate.day);
  assert.deepEqual(Object.keys(ready).sort(), ['celebrate', 'roast', 'shared', 'spicy', 'status']);

  fs.writeFileSync(path.join(outDir, 'narration.json'), '{ broken');
  assert.deepEqual(await narration(), { status: 'pending' });
});

test('an unknown mode is refused, and so is opening any other address', async (t) => {
  await assert.rejects(startServer({ stats, outDir: makeHome(t), mode: 'party' }), /Unknown mode/);
  assert.throws(() => openBrowser('https://example.com/'), /Refusing/);
  assert.throws(() => openBrowser('http://127.0.0.1:1234/#abc&calc'), /Refusing/);
});

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { startServer } from '../../src/server/index.js';
import { makePng, pngSize } from '../helpers/png.js';
import { fullStats } from '../helpers/decks.js';
import { makeHome } from '../helpers/temp.js';

const stats = fullStats();
const GOOD_PNG = makePng(1080, 1920);

async function serve(t) {
  const outDir = path.join(makeHome(t), 'wrapped');
  const revealed = [];
  const server = await startServer({ stats, outDir, reveal: (file) => revealed.push(file) });
  t.after(() => server.close());
  const send = (pathname, { token = server.token, headers = {}, ...init } = {}) =>
    fetch(`${server.origin}${pathname}`, { method: 'POST', ...init, headers: { ...(token ? { 'x-claudify-token': token } : {}), ...headers } });
  const card = (mode, body = GOOD_PNG, headers = {}, token) =>
    send(`/api/export/card?mode=${mode}`, { body, token, headers: { 'content-type': 'image/png', 'x-claudify-confirmed': 'yes', ...headers } });
  const json = (pathname, body, headers = {}) =>
    send(pathname, { body: JSON.stringify(body), headers: { 'content-type': 'application/json', ...headers } });
  return { server, outDir, revealed, send, card, json, cardPath: (mode) => path.join(outDir, 'cards', `claudify-wrapped-2026-${mode}.png`), postPath: (mode) => path.join(outDir, 'posts', `claudify-wrapped-2026-${mode}.txt`) };
}

test('a card of exactly 1080 × 1920 is saved, byte for byte, and nothing is left half written', async (t) => {
  const { card, cardPath, outDir } = await serve(t);
  const response = await card('roast');
  assert.equal(response.status, 200);
  assert.equal((await response.json()).path, cardPath('roast'));
  assert.ok(fs.readFileSync(cardPath('roast')).equals(GOOD_PNG));
  assert.deepEqual(pngSize(fs.readFileSync(cardPath('roast'))), [1080, 1920]);
  assert.deepEqual(fs.readdirSync(path.join(outDir, 'cards')), ['claudify-wrapped-2026-roast.png']);
});

test('nothing is saved before the person has confirmed, or without the token', async (t) => {
  const { card, cardPath, json, postPath } = await serve(t);
  assert.equal((await card('roast', GOOD_PNG, { 'x-claudify-confirmed': 'no' })).status, 403);
  assert.equal((await card('roast', GOOD_PNG, { 'x-claudify-confirmed': '' })).status, 403);
  assert.equal((await card('roast', GOOD_PNG, {}, 'wrong-token')).status, 401);
  assert.equal((await json('/api/export/post', { mode: 'roast', text: 'Hello there', confirmed: false })).status, 403);
  assert.equal((await json('/api/export/post', { mode: 'roast', text: 'Hello there' })).status, 403);
  assert.ok(!fs.existsSync(cardPath('roast')) && !fs.existsSync(postPath('roast')));
});

test('only a real 1080 × 1920 PNG is accepted', async (t) => {
  const { card, cardPath } = await serve(t);
  assert.equal((await card('roast', makePng(1080, 1080))).status, 400);
  assert.equal((await card('roast', makePng(1920, 1080))).status, 400);
  assert.equal((await card('roast', Buffer.from('not an image at all, just text'))).status, 400);
  assert.equal((await card('roast', GOOD_PNG, { 'content-type': 'text/plain' })).status, 415);
  assert.equal((await card('roast', Buffer.alloc(4 * 1024 * 1024, 1))).status, 413);
  assert.equal((await card('party')).status, 400);
  assert.equal((await card('../../etc')).status, 400);
  assert.ok(!fs.existsSync(cardPath('roast')));
});

test('a card cannot be sent from another site', async (t) => {
  const { card, cardPath } = await serve(t);
  assert.equal((await card('roast', GOOD_PNG, { origin: 'https://evil.example' })).status, 403);
  assert.equal((await card('roast', GOOD_PNG, { 'sec-fetch-site': 'cross-site' })).status, 403);
  assert.ok(!fs.existsSync(cardPath('roast')));
});

test('a post is cleaned again on the way in, and saved as text', async (t) => {
  const { json, postPath } = await serve(t);
  const dirty = 'Look at alpha-app and secret-client-app, mail dev@example.com, https://example.com, src/index.js, sk-ant-api03-AbCdEfGhIjKlMnOpQrStUv.';
  const response = await json('/api/export/post', { mode: 'spicy', text: dirty, confirmed: true });
  assert.equal(response.status, 200);
  const saved = await response.json();
  for (const secret of ['alpha-app', 'secret-client-app', 'dev@example.com', 'https://', 'src/index.js', 'sk-ant']) {
    assert.ok(!saved.text.includes(secret), secret);
  }
  assert.ok(saved.removed.length >= 5);
  assert.equal(fs.readFileSync(postPath('spicy'), 'utf8'), `${saved.text}\n`);
});

test('only names on the private list can be allowed back in', async (t) => {
  const { json } = await serve(t);
  const body = { mode: 'roast', text: 'alpha-app and secret-client-app and invented-name', confirmed: true };
  const keepsOne = await (await json('/api/export/post', { ...body, allow: ['alpha-app', 'invented-name'] })).json();
  assert.equal(keepsOne.text, 'alpha-app and a project and invented-name');
  const keepsNone = await (await json('/api/export/post', { ...body, allow: 'everything' })).json();
  assert.equal(keepsNone.text, 'a project and a project and invented-name');
});

test('an empty or oversized post is refused', async (t) => {
  const { json } = await serve(t);
  assert.equal((await json('/api/export/post', { mode: 'roast', text: '   ', confirmed: true })).status, 400);
  assert.equal((await json('/api/export/post', { mode: 'roast', text: 'dev@example.com', confirmed: true })).status, 400);
  assert.equal((await json('/api/export/post', { mode: 'roast', text: 'x'.repeat(5000), confirmed: true })).status, 400);
  assert.equal((await json('/api/export/post', { mode: 'roast', text: 'x'.repeat(30_000), confirmed: true })).status, 413);
  assert.equal((await json('/api/export/post', { mode: 'party', text: 'hello', confirmed: true })).status, 400);
});

test('"show in folder" only works on a card that was saved, and the page cannot choose the path', async (t) => {
  const { card, json, revealed, cardPath } = await serve(t);
  assert.equal((await json('/api/reveal', { mode: 'roast' })).status, 404);
  assert.deepEqual(revealed, []);
  await card('roast');
  const response = await json('/api/reveal', { mode: 'roast', path: 'C:\\Windows\\System32\\calc.exe', file: '../../x' });
  assert.equal(response.status, 200);
  assert.deepEqual(revealed, [cardPath('roast')]);
  assert.equal((await json('/api/reveal', { mode: 'roast' }, { 'x-ignored': '1' })).status, 200);
  assert.equal((await json('/api/reveal', { mode: '../..' })).status, 400);
});

test('everything saved stays inside the wrapped folder', async (t) => {
  const { card, json, outDir } = await serve(t);
  await card('celebrate');
  await json('/api/export/post', { mode: 'celebrate', text: 'Hello world, this is fine.', confirmed: true });
  const files = fs.readdirSync(outDir, { recursive: true }).map((name) => name.split(path.sep).join('/')).filter((name) => /\.(png|txt)$/.test(name));
  assert.deepEqual(files.sort(), ['cards/claudify-wrapped-2026-celebrate.png', 'posts/claudify-wrapped-2026-celebrate.txt']);
});

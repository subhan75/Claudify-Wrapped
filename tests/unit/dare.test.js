import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { startServer } from '../../src/server/index.js';
import { buildFacts, buildGuard } from '../../src/narrate/facts.js';
import { setKey } from '../../web/narration.js';
import { fullStats } from '../helpers/decks.js';
import { fullDraft } from '../helpers/narration.js';
import { makePng } from '../helpers/png.js';
import { makeHome } from '../helpers/temp.js';

const stats = fullStats();
const facts = buildFacts(stats);
const PROMPTS = [{ text: 'please refactor the payment gateway adapter now' }, { text: 'no, that is wrong' }];
const GOOD_PNG = makePng(1080, 1920);
const DARE = { 'x-claudify-dare': 'yes' };

/** A server in the middle of a dare, with Claude's lines on disk unless told otherwise. */
async function serve(t, { narration = true, roll = () => 1, strictPost, strictHero } = {}) {
  const outDir = path.join(makeHome(t), 'wrapped');
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, 'facts.json'), JSON.stringify(facts));
  fs.writeFileSync(path.join(outDir, 'guard.json'), JSON.stringify(buildGuard(stats, facts, PROMPTS)));
  const draft = fullDraft(facts);
  if (strictPost) setKey(draft, 'strict.roast.post', strictPost);
  if (strictHero) setKey(draft, 'strict.roast.hero', strictHero);
  if (narration) fs.writeFileSync(path.join(outDir, 'narration.json'), JSON.stringify({ version: 1, ...draft }));
  const calls = [];
  const revealed = [];
  const server = await startServer({ stats, mode: 'dare', outDir, roll: (n) => { calls.push(n); return roll(n); }, reveal: (file) => revealed.push(file) });
  t.after(() => server.close());
  const base = { 'x-claudify-token': server.token };
  const json = (pathname, body, headers = {}) =>
    fetch(`${server.origin}${pathname}`, { method: 'POST', headers: { ...base, 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
  const status = async () => (await fetch(`${server.origin}/api/dare`, { headers: base })).json();
  const card = (headers = DARE, body = GOOD_PNG) =>
    fetch(`${server.origin}/api/export/card?mode=dare`, { method: 'POST', headers: { ...base, 'content-type': 'image/png', ...headers }, body });
  return { server, outDir, draft, calls, revealed, json, status, card, files: { card: path.join(outDir, 'cards', 'claudify-wrapped-2026-dare.png'), post: path.join(outDir, 'posts', 'claudify-wrapped-2026-dare.txt') } };
}

test('before the dare is accepted, nothing can be saved, posted, shown or opened', async (t) => {
  const { json, status, card, files, calls } = await serve(t);
  assert.deepEqual(await status(), { state: 'idle' });
  assert.equal((await card()).status, 403);
  assert.equal((await json('/api/export/post', { mode: 'dare' }, DARE)).status, 403);
  assert.equal((await json('/api/reveal', { mode: 'dare' })).status, 403);
  assert.equal((await json('/api/dare/opened', {})).status, 403);
  assert.ok(!fs.existsSync(files.card) && !fs.existsSync(files.post));
  assert.deepEqual(calls, [], 'the dice were not rolled yet');
});

test('only exactly "I DARE" starts it', async (t) => {
  const { json, status, calls } = await serve(t);
  for (const phrase of ['i dare', 'I dare', 'I DARE ', ' I DARE', 'I  DARE', 'IDARE', '', null, 5, 'I DARE!']) {
    assert.equal((await json('/api/dare/start', { phrase })).status, 400, JSON.stringify(phrase));
  }
  assert.deepEqual(await status(), { state: 'idle' });
  assert.deepEqual(calls, []);
  const ok = await json('/api/dare/start', { phrase: 'I DARE' });
  assert.equal(ok.status, 200);
});

test('the dice roll once on the server, so a refresh cannot fish for another voice', async (t) => {
  const { json, status, calls } = await serve(t, { roll: () => 1 });
  const first = await (await json('/api/dare/start', { phrase: 'I DARE' })).json();
  const again = await (await json('/api/dare/start', { phrase: 'I DARE' })).json();
  assert.deepEqual([first.voice, again.voice], ['roast', 'roast']);
  assert.deepEqual(calls, [3], 'one roll, among the three voices');
  assert.equal((await status()).voice, 'roast');
});

test('the dice can land on any of the three voices, and never on Dare', async (t) => {
  for (const [index, voice] of ['celebrate', 'roast', 'spicy'].entries()) {
    const { json } = await serve(t, { roll: () => index });
    assert.equal((await (await json('/api/dare/start', { phrase: 'I DARE' })).json()).voice, voice);
  }
});

test('with the real dice, a hundred rolls give each voice sometimes and nothing else', async (t) => {
  const seen = new Set();
  for (let i = 0; i < 60; i += 1) {
    const outDir = path.join(makeHome(t), 'wrapped');
    const server = await startServer({ stats, mode: 'dare', outDir });
    const response = await fetch(`${server.origin}/api/dare/start`, {
      method: 'POST', headers: { 'x-claudify-token': server.token, 'content-type': 'application/json' }, body: '{"phrase":"I DARE"}',
    });
    seen.add((await response.json()).voice);
    await server.close();
  }
  assert.deepEqual([...seen].sort(), ['celebrate', 'roast', 'spicy']);
});

test('the sealed card gets only the prompt-free hero line, and waits until Claude has written it', async (t) => {
  const waiting = await serve(t, { narration: false });
  await waiting.json('/api/dare/start', { phrase: 'I DARE' });
  assert.deepEqual(await waiting.status(), { state: 'rolled', voice: 'roast', ready: false, hero: null });
  assert.equal((await waiting.json('/api/export/post', { mode: 'dare' }, DARE)).status, 409);

  const ready = await serve(t, { strictHero: 'The prompt-free line for the sealed card.' });
  await ready.json('/api/dare/start', { phrase: 'I DARE' });
  const info = await ready.status();
  assert.equal(info.ready, true);
  assert.equal(info.hero, 'The prompt-free line for the sealed card.');
  assert.notEqual(info.hero, ready.draft.roast.hero, 'not the line that may quote prompts');
  assert.ok(!JSON.stringify(info).includes(ready.draft.strict.roast.post), 'the post text is never sent to the page');
});

test('"Post it" saves the card and the prompt-free post, and ignores anything the page sends as text', async (t) => {
  const { json, card, files, draft, revealed } = await serve(t);
  await json('/api/dare/start', { phrase: 'I DARE' });
  assert.equal((await card({})).status, 403, 'the card needs the dare permission');
  assert.equal((await card()).status, 200);
  const posted = await json('/api/export/post', { mode: 'dare', text: 'EVIL TEXT THE PAGE MADE UP', confirmed: true }, DARE);
  assert.equal(posted.status, 200);
  const result = await posted.json();
  assert.equal(result.text, draft.strict.roast.post);
  assert.equal(fs.readFileSync(files.post, 'utf8'), `${draft.strict.roast.post}\n`);
  assert.ok(fs.readFileSync(files.card).equals(GOOD_PNG));
  assert.equal((await json('/api/reveal', { mode: 'dare' })).status, 200);
  assert.deepEqual(revealed, [files.card]);
});

test('"I posted it" works only after both the card and the post have been handed over', async (t) => {
  const { json, card, status } = await serve(t);
  await json('/api/dare/start', { phrase: 'I DARE' });
  assert.equal((await json('/api/dare/opened', {})).status, 403, 'nothing posted yet');
  await card();
  assert.equal((await json('/api/dare/opened', {})).status, 403, 'only the card so far');
  assert.equal((await status()).state, 'rolled');
  await json('/api/export/post', { mode: 'dare' }, DARE);
  assert.equal((await status()).state, 'posted');
  assert.equal((await json('/api/dare/opened', {})).status, 200);
  const done = await status();
  assert.deepEqual([done.state, done.voice], ['opened', 'roast']);
  // Rolling again changes nothing.
  assert.equal((await (await json('/api/dare/start', { phrase: 'I DARE' })).json()).voice, 'roast');
});

test('a post that names a project or copies a prompt is never handed over, whatever was allowed elsewhere', async (t) => {
  for (const [label, strictPost] of [
    ['a repository name', `Claude reviewed my year. It named alpha-app and ${'more words '.repeat(12)}What is your archetype?`],
    ['a prompt', `Claude reviewed my year. I once said please refactor the payment gateway ${'filler words '.repeat(12)}What is your archetype?`],
  ]) {
    const { json, files } = await serve(t, { strictPost });
    await json('/api/dare/start', { phrase: 'I DARE' });
    // Even a page that claims a repository was allowed back in cannot get this through.
    const response = await json('/api/export/post', { mode: 'dare', allow: ['alpha-app'], confirmed: true }, DARE);
    assert.equal(response.status, 409, label);
    assert.match((await response.json()).error, /unsafe/);
    assert.ok(!fs.existsSync(files.post), `${label} was saved`);
  }
});

test('on a dare, private names are removed even when the line passed the checks', async (t) => {
  // The guard lists "alpha-app"; a hand-edited narration file is the only way a name could get this far.
  const { json, files } = await serve(t);
  const outDir = path.dirname(path.dirname(files.card));
  const guard = JSON.parse(fs.readFileSync(path.join(outDir, 'guard.json'), 'utf8'));
  guard.privateNames = guard.privateNames.filter((name) => name !== 'alpha-app'); // as if the guard missed it
  fs.writeFileSync(path.join(outDir, 'guard.json'), JSON.stringify(guard));
  const narration = JSON.parse(fs.readFileSync(path.join(outDir, 'narration.json'), 'utf8'));
  narration.strict.roast.post = `${narration.strict.roast.post} I also love alpha-app a lot.`;
  fs.writeFileSync(path.join(outDir, 'narration.json'), JSON.stringify(narration));
  await json('/api/dare/start', { phrase: 'I DARE' });
  const posted = await (await json('/api/export/post', { mode: 'dare', allow: ['alpha-app'] }, DARE)).json();
  assert.ok(!posted.text.includes('alpha-app'));
  assert.ok(posted.text.includes('a project'));
  assert.ok(!fs.readFileSync(files.post, 'utf8').includes('alpha-app'));
});

test('the Dare lines never come out of the ordinary narration endpoint', async (t) => {
  const { server, json } = await serve(t);
  await json('/api/dare/start', { phrase: 'I DARE' });
  const body = await (await fetch(`${server.origin}/api/narration`, { headers: { 'x-claudify-token': server.token } })).json();
  assert.equal(body.strict, undefined);
});

test('every Dare step needs the token and the right origin', async (t) => {
  const { server } = await serve(t);
  const hit = (pathname, headers) => fetch(`${server.origin}${pathname}`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: '{"phrase":"I DARE"}' });
  assert.equal((await hit('/api/dare/start', {})).status, 401);
  assert.equal((await hit('/api/dare/start', { 'x-claudify-token': server.token, origin: 'https://evil.example' })).status, 403);
  assert.equal((await fetch(`${server.origin}/api/dare`)).status, 401);
});

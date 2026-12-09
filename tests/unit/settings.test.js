// The settings change is tested on throwaway folders only. Every folder is checked to be test data
// before anything is written, so these tests can never touch the real Claude Code settings.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { startServer } from '../../src/server/index.js';
import { applyRetention, readRetention } from '../../src/server/settings.js';
import { fullStats } from '../helpers/decks.js';
import { assertSandboxed } from '../helpers/sandbox.js';
import { makeHome } from '../helpers/temp.js';

/** A fake Claude folder with a settings file, and a place for backups. */
function setup(t, content) {
  const configDir = assertSandboxed(makeHome(t));
  const backups = assertSandboxed(path.join(makeHome(t), 'backups'));
  const file = path.join(configDir, 'settings.json');
  if (content !== undefined) fs.writeFileSync(file, content);
  return { configDir, backups, file };
}
const read = (file) => fs.readFileSync(file, 'utf8');

const SAMPLE = `{
    "model": "opus",
    "permissions": { "allow": ["Bash(git status)"], "deny": [] },
    "cleanupPeriodDays": 30,
    "env": { "A": "1" },
    "theme": "dark"
}
`;

test('it reads the current value, the default, or says why it cannot', (t) => {
  const { configDir } = setup(t, SAMPLE);
  const info = readRetention(configDir);
  assert.deepEqual([info.exists, info.current, info.explicit, info.target], [true, 30, true, 400]);

  const none = readRetention(setup(t).configDir);
  assert.deepEqual([none.exists, none.current, none.explicit], [false, 30, false]);

  const absent = readRetention(setup(t, '{ "model": "opus" }').configDir);
  assert.deepEqual([absent.current, absent.explicit], [30, false]);

  assert.equal(readRetention(setup(t, '{ not json').configDir).problem, 'invalid-json');
  assert.equal(readRetention(setup(t, '[1, 2]').configDir).problem, 'not-an-object');
  assert.equal(readRetention(setup(t, '"text"').configDir).problem, 'not-an-object');
  assert.equal(readRetention(setup(t, '{ "cleanupPeriodDays": "30" }').configDir).problem, 'unexpected-value');
  assert.equal(readRetention(setup(t, '{ "cleanupPeriodDays": -5 }').configDir).problem, 'unexpected-value');
  assert.equal(readRetention(setup(t, `﻿${SAMPLE}`).configDir).current, 30, 'a byte order mark is tolerated');
});

test('it changes cleanupPeriodDays and nothing else, in the same layout', (t) => {
  const { configDir, backups, file } = setup(t, SAMPLE);
  const result = applyRetention(configDir, backups);
  assert.deepEqual(result, { changed: true, from: 30, to: 400 });

  const after = read(file);
  assert.deepEqual(JSON.parse(after), { ...JSON.parse(SAMPLE), cleanupPeriodDays: 400 });
  // Same indentation, same order, same trailing newline: the only different line is the setting.
  assert.equal(after, SAMPLE.replace('"cleanupPeriodDays": 30', '"cleanupPeriodDays": 400'));
  assert.deepEqual(Object.keys(JSON.parse(after)), Object.keys(JSON.parse(SAMPLE)));
  assert.deepEqual(fs.readdirSync(configDir), ['settings.json'], 'no stray files in the Claude folder');
});

test('a setting that was missing is added at the end, leaving the rest alone', (t) => {
  const { configDir, backups, file } = setup(t, '{\n  "model": "opus",\n  "theme": "dark"\n}\n');
  assert.equal(applyRetention(configDir, backups).changed, true);
  assert.equal(read(file), '{\n  "model": "opus",\n  "theme": "dark",\n  "cleanupPeriodDays": 400\n}\n');
});

test('a missing file is created with just the one line', (t) => {
  const { configDir, backups, file } = setup(t);
  assert.deepEqual(applyRetention(configDir, backups), { changed: true, from: 30, to: 400 });
  assert.equal(read(file), '{\n  "cleanupPeriodDays": 400\n}\n');
  assert.ok(!fs.existsSync(backups), 'there was nothing to back up');
});

test('line endings and a byte order mark are kept', (t) => {
  const crlf = SAMPLE.replaceAll('\n', '\r\n');
  const one = setup(t, `﻿${crlf}`);
  applyRetention(one.configDir, one.backups);
  assert.equal(read(one.file), `﻿${crlf.replace('"cleanupPeriodDays": 30', '"cleanupPeriodDays": 400')}`);
});

test('a copy of the original is kept, and a second change never overwrites it', (t) => {
  const { configDir, backups, file } = setup(t, SAMPLE);
  applyRetention(configDir, backups);
  assert.equal(read(path.join(backups, 'settings.before.json')), SAMPLE);
  // Lower it by hand and change it again: the first original must survive.
  fs.writeFileSync(file, read(file).replace('400', '90'));
  applyRetention(configDir, backups);
  assert.equal(read(path.join(backups, 'settings.before.json')), SAMPLE);
});

test('a file that is not valid, or has an odd value, is refused and left exactly as it was', (t) => {
  for (const content of ['{ "model": "opus", }', '[]', '{ "cleanupPeriodDays": "thirty" }', '', 'null']) {
    const { configDir, backups, file } = setup(t, content);
    const result = applyRetention(configDir, backups);
    assert.equal(result.changed, false, content);
    assert.ok(result.problem, content);
    assert.equal(read(file), content, `"${content}" was changed`);
    assert.ok(!fs.existsSync(backups), 'no backup is made for a change that did not happen');
  }
});

test('nothing happens when it is already long enough', (t) => {
  for (const days of [400, 1000]) {
    const content = `{ "cleanupPeriodDays": ${days} }\n`;
    const { configDir, backups, file } = setup(t, content);
    assert.deepEqual(applyRetention(configDir, backups), { changed: false, unchanged: true, current: days });
    assert.equal(read(file), content);
  }
});

test('the switch does not exist unless the server is told where Claude Code keeps its settings', async (t) => {
  const outDir = path.join(makeHome(t), 'wrapped');
  const server = await startServer({ stats: fullStats(), outDir });
  t.after(() => server.close());
  const call = (pathname, init = {}) => fetch(`${server.origin}${pathname}`, { ...init, headers: { 'x-claudify-token': server.token, 'content-type': 'application/json' } });
  assert.deepEqual((await (await call('/api/session')).json()).features, { retention: false });
  assert.equal((await call('/api/retention')).status, 404);
  assert.equal((await call('/api/retention', { method: 'POST', body: '{"confirm":true}' })).status, 404);
});

test('over HTTP: it asks first, needs a clear yes, and needs the token', async (t) => {
  const { configDir, file } = setup(t, SAMPLE);
  const outDir = path.join(makeHome(t), 'wrapped');
  const server = await startServer({ stats: fullStats(), outDir, configDir });
  t.after(() => server.close());
  const call = (pathname, { token = server.token, headers = {}, ...init } = {}) =>
    fetch(`${server.origin}${pathname}`, { ...init, headers: { ...(token ? { 'x-claudify-token': token } : {}), 'content-type': 'application/json', ...headers } });

  assert.equal((await (await call('/api/session')).json()).features.retention, true);
  const preview = await (await call('/api/retention')).json();
  assert.deepEqual([preview.current, preview.target, preview.file], [30, 400, file]);
  assert.equal(read(file), SAMPLE, 'looking changes nothing');

  for (const body of ['{}', '{"confirm":"yes"}', '{"confirm":false}', '{"confirm":1}']) {
    assert.equal((await call('/api/retention', { method: 'POST', body })).status, 403, body);
  }
  assert.equal((await call('/api/retention', { method: 'POST', body: '{"confirm":true}', token: null })).status, 401);
  assert.equal((await call('/api/retention', { method: 'POST', body: '{"confirm":true}', headers: { origin: 'https://evil.example' } })).status, 403);
  assert.equal(read(file), SAMPLE, 'nothing changed without a clear yes');

  const done = await call('/api/retention', { method: 'POST', body: '{"confirm":true}' });
  assert.equal(done.status, 200);
  assert.equal(JSON.parse(read(file)).cleanupPeriodDays, 400);
  assert.ok(fs.existsSync(path.join(outDir, 'backups', 'settings.before.json')));
});

test('over HTTP: a broken settings file is reported and left alone', async (t) => {
  const { configDir, file } = setup(t, '{ "model": ');
  const server = await startServer({ stats: fullStats(), outDir: path.join(makeHome(t), 'wrapped'), configDir });
  t.after(() => server.close());
  const headers = { 'x-claudify-token': server.token, 'content-type': 'application/json' };
  assert.equal((await (await fetch(`${server.origin}/api/retention`, { headers })).json()).problem, 'invalid-json');
  const response = await fetch(`${server.origin}/api/retention`, { method: 'POST', headers, body: '{"confirm":true}' });
  assert.equal(response.status, 409);
  assert.equal(read(file), '{ "model": ');
});

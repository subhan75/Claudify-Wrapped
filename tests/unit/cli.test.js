import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { FIXTURES_DIR } from '../helpers/sandbox.js';
import { makeHome } from '../helpers/temp.js';

const cli = fileURLToPath(new URL('../../src/cli.js', import.meta.url));

test('"stats" saves its files in the home folder and leaves Claude data untouched', (t) => {
  const home = makeHome(t);
  const data = path.join(makeHome(t), 'claude');
  fs.cpSync(path.join(FIXTURES_DIR, 'claude-home-macos'), data, { recursive: true });
  const listing = () => fs.readdirSync(data, { recursive: true }).map((f) => `${f}:${fs.statSync(path.join(data, f)).size}`);
  const before = listing();

  const output = execFileSync(process.execPath, [cli, 'stats', '--year', '2026'], {
    encoding: 'utf8',
    env: { ...process.env, HOME: home, USERPROFILE: home, CLAUDE_CONFIG_DIR: data },
  });

  const stats = JSON.parse(fs.readFileSync(path.join(home, 'wrapped', 'stats.json'), 'utf8'));
  assert.equal(stats.year, 2026);
  const sample = fs.readFileSync(path.join(home, 'wrapped', 'corrections-sample.txt'), 'utf8');
  assert.match(sample, /1 prompts counted as corrections/);
  assert.match(sample, /no, that is wrong/);
  assert.ok(!output.includes('no, that is wrong'), 'prompt text stays out of the terminal');
  assert.deepEqual(listing(), before);
});

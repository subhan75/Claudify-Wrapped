// The same input must give identical stats on every run and every system.
// To accept a deliberate change: UPDATE_GOLDEN=1 npm test, then review the diff.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { scanClaudeData } from '../../src/scan/index.js';
import { buildStats } from '../../src/stats/index.js';
import { at, commit, many } from '../helpers/data.js';
import { FIXTURES_DIR } from '../helpers/sandbox.js';

const GOLDEN = path.join(FIXTURES_DIR, 'expected-stats.json');

const git = {
  commits: many(24, (i) =>
    commit({ time: at(3, 3 + (i % 8), 9 + (i % 12)), tagged: i < 22, added: 100 + i, repo: i % 2 }),
  ),
  repos: [{ id: 0, name: 'sample-app' }, { id: 1, name: 'side-project' }],
  privateNames: ['acme', 'sample-app'],
};

async function build(platform) {
  const claude = await scanClaudeData(path.join(FIXTURES_DIR, `claude-home-${platform}`));
  return JSON.stringify(buildStats(claude, git, { year: 2026 }), null, 2) + '\n';
}

test('identical results across runs and path styles, matching the saved copy', async () => {
  const first = await build('macos');
  if (process.env.UPDATE_GOLDEN) fs.writeFileSync(GOLDEN, first);
  assert.equal(await build('macos'), first);
  assert.equal(await build('windows'), first);
  assert.deepEqual(JSON.parse(first), JSON.parse(fs.readFileSync(GOLDEN, 'utf8')));
});

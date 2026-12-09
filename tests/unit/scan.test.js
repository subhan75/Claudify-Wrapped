import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { scanClaudeData } from '../../src/scan/index.js';
import { formatSummary } from '../../src/scan/summary.js';
import { assertSandboxed, FIXTURES_DIR } from '../helpers/sandbox.js';

const PROJECTS = {
  macos: '/Users/dev/work/sample-app',
  windows: 'C:\\Users\\dev\\work\\sample-app',
};
const ms = (iso) => Date.parse(iso);
const total = (items, key) => items.reduce((sum, item) => sum + item[key], 0);

for (const [platform, project] of Object.entries(PROJECTS)) {
  const home = assertSandboxed(path.join(FIXTURES_DIR, `claude-home-${platform}`));

  test(`${platform}: exact counts`, async () => {
    const scan = await scanClaudeData(home);
    assert.deepEqual(
      scan.prompts.map((p) => [p.text, p.inHistory, p.inTranscript]),
      [
        ['set up the repo', true, false],
        ['add a login page', true, true],
        ['no, that is wrong', true, true],
        ['please fix the button', false, true],
        ['thanks, ship it', false, true],
      ],
    );
    assert.deepEqual(scan.commands.map((c) => c.text), ['/clear']);
    assert.equal(scan.sessions.length, 2);
    // 6 + 8 minutes around the 54 minute break, then 10 minutes in the second session.
    assert.deepEqual(scan.sessions.map((s) => s.activeMs / 60000), [14, 10]);
    assert.equal(scan.replies.length, 4);
    assert.deepEqual(scan.toolUses.map((u) => [u.name, u.runsGitCommit]), [['Edit', false], ['Bash', true]]);
    assert.equal(scan.interrupts.length, 1);
    assert.deepEqual(scan.compactions.map((c) => c.trigger), ['auto']);
    assert.equal(scan.subagentRuns, 1);
    assert.deepEqual(scan.subagentsBySession, { '00000000-0000-4000-8000-000000000001': 1 });
    assert.deepEqual(scan.projects, [project]);
    assert.deepEqual(scan.problems, { malformedLines: 1, unreadableFiles: 0 });
  });

  test(`${platform}: each request's tokens are counted once`, async () => {
    const { usage } = await scanClaudeData(home);
    assert.equal(usage.length, 5);
    assert.equal(total(usage, 'cacheWrite1h'), 20);
    assert.deepEqual(
      ['input', 'output', 'cacheWrite', 'cacheRead'].map((key) => total(usage, key)),
      [500, 250, 50, 100],
    );
  });

  test(`${platform}: exact date ranges per source`, async () => {
    const { coverage } = await scanClaudeData(home);
    assert.deepEqual(coverage, {
      history: { from: ms('2026-03-05T18:00:00Z'), to: ms('2026-11-20T10:07:00Z') },
      transcripts: { from: ms('2026-11-20T09:00:00Z'), to: ms('2026-12-01T12:10:00Z') },
      statsCache: { from: ms('2026-11-20'), to: ms('2026-11-20') },
    });
  });
}

test('the summary reports counts and dates, never prompt text', async () => {
  const scan = await scanClaudeData(path.join(FIXTURES_DIR, 'claude-home-macos'));
  const summary = formatSummary(scan);
  assert.match(summary, /Prompts\s+5: 2 in both sources, 1 only in history, 2 only in transcripts/);
  assert.match(summary, /claude-vscode 1/);
  for (const prompt of scan.prompts) assert.ok(!summary.includes(prompt.text));
  assert.ok(!summary.includes('sample-app'));
});

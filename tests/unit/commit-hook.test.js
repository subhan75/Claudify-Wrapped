import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { findAttribution } from '../../scripts/check-commit-message.js';

const hooksDir = fileURLToPath(new URL('../../.githooks', import.meta.url));

function commit(message) {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'claudify-hook-'));
  const git = (...args) =>
    spawnSync('git', ['-C', repo, '-c', 'user.name=Test', '-c', 'user.email=test@example.com', ...args], {
      encoding: 'utf8',
    });
  try {
    git('init', '--quiet');
    return git('-c', `core.hooksPath=${hooksDir}`, 'commit', '--allow-empty', '-m', message);
  } finally {
    fs.rmSync(repo, { recursive: true, force: true });
  }
}

const rejected = [
  'feat: x\n\nCo-Authored-By: Claude Sonnet <noreply@anthropic.com>',
  'feat: x\n\nco-authored-by: claude <someone@example.com>',
  'feat: x\n\n🤖 Generated with [Claude Code](https://claude.com/claude-code)',
  'feat: x\n\nClaude-Session: https://example.com/session',
];

const allowed = [
  'feat: add scanner',
  'feat: detect Co-Authored-By trailers naming Claude',
  'feat: x\n\nCo-Authored-By: A Person <person@example.com>',
];

test('git refuses a commit that carries AI attribution', () => {
  for (const message of rejected) {
    const result = commit(message);
    assert.notEqual(result.status, 0, `should reject: ${message}`);
    assert.match(result.stderr, /Commit rejected/);
  }
});

test('git accepts ordinary commits', () => {
  for (const message of allowed) {
    const result = commit(message);
    assert.equal(result.status, 0, `should accept: ${message}\n${result.stderr}`);
  }
});

test('comment lines in the message are ignored', () => {
  assert.deepEqual(findAttribution('feat: x\n# Co-Authored-By: Claude'), []);
});

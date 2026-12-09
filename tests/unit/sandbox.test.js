import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { resolveConfigDir } from '../../src/scan/config-dir.js';
import { assertSandboxed, FIXTURES_DIR, REAL_CONFIG_DIR } from '../helpers/sandbox.js';

test('the guard fails when pointed at the real Claude directory', () => {
  assert.throws(() => assertSandboxed(REAL_CONFIG_DIR), /not test data/);
  assert.throws(() => assertSandboxed(path.join(REAL_CONFIG_DIR, 'projects')), /not test data/);
});

test('the guard fails when pointed at the real home directory', () => {
  assert.throws(() => assertSandboxed(os.userInfo().homedir), /not test data/);
});

test('the guard is not fooled by letter case or ".." segments', () => {
  if (process.platform !== 'linux') {
    assert.throws(() => assertSandboxed(REAL_CONFIG_DIR.toUpperCase()), /not test data/);
  }
  const escape = path.join(FIXTURES_DIR, '..', '..');
  assert.throws(() => assertSandboxed(escape), /not test data/);
});

test('the guard accepts temp directories and fixtures', () => {
  assertSandboxed(path.join(os.tmpdir(), 'anything'));
  assertSandboxed(path.join(FIXTURES_DIR, 'claude-home-macos'));
});

test('this test run itself is sandboxed (run it with "npm test")', () => {
  assertSandboxed(resolveConfigDir());
  assertSandboxed(path.join(os.homedir(), '.claude'));
});

test('CLAUDE_CONFIG_DIR wins over the home directory', () => {
  assert.equal(resolveConfigDir({ CLAUDE_CONFIG_DIR: 'custom' }), path.resolve('custom'));
  assert.equal(resolveConfigDir({}), path.join(os.homedir(), '.claude'));
});

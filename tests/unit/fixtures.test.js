import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { generate } from '../fixtures/generate.js';
import { FIXTURES_DIR } from '../helpers/sandbox.js';

function snapshot(root) {
  const files = {};
  for (const home of ['claude-home-macos', 'claude-home-windows']) {
    const dir = path.join(root, home);
    for (const name of fs.readdirSync(dir, { recursive: true }).sort()) {
      const file = path.join(dir, name);
      if (fs.statSync(file).isFile()) {
        files[`${home}/${name.split(path.sep).join('/')}`] = fs.readFileSync(file, 'utf8');
      }
    }
  }
  return files;
}

test('committed fixtures match the generator, byte for byte', () => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'claudify-fixtures-'));
  try {
    generate(temp);
    assert.deepEqual(snapshot(FIXTURES_DIR), snapshot(temp));
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
});

test('the Windows fixture really uses CRLF and the macOS one does not', () => {
  const files = snapshot(FIXTURES_DIR);
  assert.match(files['claude-home-windows/history.jsonl'], /\r\n/);
  assert.doesNotMatch(files['claude-home-macos/history.jsonl'], /\r/);
});

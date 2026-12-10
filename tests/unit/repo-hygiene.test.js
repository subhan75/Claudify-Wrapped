// The repository is meant to go public: nothing private may be in its files or its history.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { scanRepository } from '../../scripts/scan-public.js';

test('no keys, personal paths or personal names in the files or the history', () => {
  const findings = scanRepository();
  assert.deepEqual(findings.map((f) => `${f.where}: ${f.what}`), []);
});

test('installing the product downloads nothing: the root package has no dependencies', () => {
  const root = JSON.parse(fs.readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
  assert.equal(root.dependencies, undefined);
  assert.equal(root.devDependencies, undefined);
  assert.equal(fs.existsSync(new URL('../../package-lock.json', import.meta.url)), false, 'no lockfile, so nothing to install');
});

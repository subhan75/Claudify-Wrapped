// The repository is meant to go public: nothing private may be in its files or its history.
import assert from 'node:assert/strict';
import test from 'node:test';
import { scanRepository } from '../../scripts/scan-public.js';

test('no keys, personal paths or personal names in the files or the history', () => {
  const findings = scanRepository();
  assert.deepEqual(findings.map((f) => `${f.where}: ${f.what}`), []);
});

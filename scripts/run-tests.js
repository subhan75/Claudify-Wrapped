// Runs every *.test.js under tests/ with a throwaway home folder, so no test can
// reach the real Claude data or git settings. Works the same on every Node 20+.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const testsDir = fileURLToPath(new URL('../tests/', import.meta.url));
const files = fs
  .readdirSync(testsDir, { recursive: true })
  .filter((name) => name.endsWith('.test.js'))
  .sort()
  .map((name) => path.join(testsDir, name));

if (files.length === 0) {
  console.error('No test files found.');
  process.exit(1);
}

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'claudify-test-home-'));
const gitConfig = path.join(home, 'gitconfig');
fs.writeFileSync(gitConfig, '');

const result = spawnSync(process.execPath, ['--test', ...files], {
  stdio: 'inherit',
  env: {
    ...process.env,
    HOME: home,
    USERPROFILE: home,
    CLAUDE_CONFIG_DIR: path.join(home, '.claude'),
    GIT_CONFIG_GLOBAL: gitConfig,
    GIT_CONFIG_NOSYSTEM: '1',
    // Stats use local time; a fixed zone makes expected results the same everywhere.
    TZ: 'UTC',
  },
});

fs.rmSync(home, { recursive: true, force: true });
process.exit(result.status ?? 1);

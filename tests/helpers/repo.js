import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const ME = 'dev@example.com';
export const CLAUDE = 'Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>';

export function tempDir(t) {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'claudify-git-')));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 }));
  return dir;
}

export function run(dir, args, env = {}) {
  return execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', env: { ...process.env, ...env } });
}

/** A throwaway repository with local-only settings. */
export function makeRepo(dir) {
  fs.mkdirSync(dir, { recursive: true });
  run(dir, ['init', '--quiet', '-b', 'main']);
  run(dir, ['config', 'user.name', 'Dev']);
  run(dir, ['config', 'user.email', ME]);
  run(dir, ['config', 'core.autocrlf', 'false']);
  return dir;
}

let minute = 0;

/** Writes files and commits them. Each commit gets its own time unless one is given. */
export function commit(dir, files, message, { email = ME, date } = {}) {
  for (const [name, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), content);
  }
  run(dir, ['add', '-A']);
  const when = date ?? new Date(Date.UTC(2026, 5, 1, 12, (minute += 1))).toISOString();
  run(dir, ['commit', '--quiet', '--allow-empty', '-m', message], {
    GIT_AUTHOR_DATE: when,
    GIT_COMMITTER_DATE: when,
    GIT_AUTHOR_EMAIL: email,
    GIT_AUTHOR_NAME: 'Author',
  });
}

import { execFile } from 'node:child_process';

// A repository's own config can name programs for git to run. These settings
// keep reading a repository from executing anything, and make output predictable.
const SAFE_CONFIG = [
  'core.fsmonitor=false',
  'log.showSignature=false',
  'log.showRoot=true',
  'diff.renames=true',
  'core.quotePath=false',
];

/** Runs git in a directory with an argument array. Resolves to null if git fails. */
export function git(dir, args) {
  const env = { ...process.env, GIT_OPTIONAL_LOCKS: '0' };
  delete env.GIT_DIR;
  delete env.GIT_WORK_TREE;
  const full = ['-C', dir, ...SAFE_CONFIG.flatMap((setting) => ['-c', setting]), ...args];
  return new Promise((resolve) => {
    execFile('git', full, { env, maxBuffer: 512 * 1024 * 1024, windowsHide: true }, (error, stdout) => {
      resolve(error ? null : stdout);
    });
  });
}

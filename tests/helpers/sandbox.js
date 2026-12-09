import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const FIXTURES_DIR = fileURLToPath(new URL('../fixtures/', import.meta.url));

// os.userInfo() asks the operating system, so it ignores the HOME and USERPROFILE
// overrides that the test runner sets.
export const REAL_CONFIG_DIR = path.join(os.userInfo().homedir, '.claude');

/** Resolves symlinks (macOS temp dirs are symlinked) even if the leaf does not exist yet. */
function canonical(target) {
  let current = path.resolve(target);
  const missing = [];
  while (!fs.existsSync(current) && path.dirname(current) !== current) {
    missing.unshift(path.basename(current));
    current = path.dirname(current);
  }
  const full = path.join(fs.realpathSync.native(current), ...missing);
  // Windows and macOS file systems ignore case by default.
  return process.platform === 'linux' ? full : full.toLowerCase();
}

function isInside(child, parent) {
  const relative = path.relative(parent, child);
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
}

/** Throws unless dir is test data: inside the temp dir or tests/fixtures. */
export function assertSandboxed(dir) {
  const target = canonical(dir);
  const real = canonical(REAL_CONFIG_DIR);
  const allowed = [os.tmpdir(), FIXTURES_DIR].map(canonical);
  if (isInside(target, real) || !allowed.some((root) => isInside(target, root))) {
    throw new Error(`Refusing to run tests against a directory that is not test data: ${dir}`);
  }
  return dir;
}

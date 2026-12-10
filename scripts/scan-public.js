// Before the repository goes public: is anything in it, or in its history, private?
// Checks tracked files and every change ever committed for keys, personal paths, and the identity
// of whoever runs it (taken from git and the computer at run time, so this file holds none of it).
//
//   node scripts/scan-public.js          report, exit 1 if anything is found
//   node scripts/scan-public.js --deep   also look for the project names in ~/wrapped/stats.json
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { EMAIL, isBlockable, SECRETS } from '../web/safety.js';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const git = (...args) => execFileSync('git', ['-C', ROOT, ...args], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });

// Fake values that tests plant on purpose, to prove they get caught.
const KNOWN_FAKES = [
  'sk-ant-api03-AbCdEfGhIjKlMnOpQrStUv', 'ghp_abcdefghijklmnopqrstuvwxyz0123456789', 'AKIAIOSFODNN7EXAMPLE',
  'xoxb-1234567890-abcdefghij', '-----BEGIN RSA PRIVATE KEY-----', 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0',
  'deadbeefdeadbeefdeadbeefdeadbeefdeadbeef', 'password=hunter2', 'api_key: abc123', 'SECRETTOKEN', 'token=',
];
// Example addresses used in tests and docs.
// Addresses that cannot belong to anyone: examples, test lookalikes and service addresses.
const SAFE_EMAIL = /@((.+\.)?example(\.[a-z]+)+|((users\.)?noreply\.github\.[a-z]+)(\.example\.com)?|anthropic\.com|host\.example|[a-z]\.co)$/i;
const GENERIC_NAMES = new Set(['runner', 'runneradmin', 'dev', 'user', 'admin', 'root', 'me', 'test']);

// The README's launch video and its poster are published on purpose. Every other image stays
// forbidden, so a generated story card can never be committed by mistake.
const PUBLISHED_MEDIA = new Set(['media/launch-poster.jpg', 'media/claudify-wrapped-launch.mp4']);
// Binary files have no lines to read; their names are still checked.
const BINARY = /\.(png|jpe?g|gif|webp|mp4|mov|webm)$/i;
const FORBIDDEN_FILES = [/^docs\//, /^CLAUDE\.md$/, /(^|\/)\.env(\.|$)/, /\.(pem|key|p12|pfx)$/i, /(^|\/)node_modules\//, /(^|\/)wrapped\//, /settings\.local\.json$/, /\.(png|jpe?g|gif|webp)$/i];
const PERSONAL_PATHS = [/[A-Za-z]:\\\\?Users\\\\?(?!dev\b|me\b)[A-Za-z0-9][A-Za-z0-9._-]*/, /\/Users\/(?!dev\b|me\b)[A-Za-z0-9][A-Za-z0-9._-]*/, /\/home\/(?!me\b|user\b|dev\b|runner\b)[A-Za-z0-9][A-Za-z0-9._-]*/];
// In code, "token = …" is a variable, not a secret: only literal-looking keys count there.
const KEY_VALUE = SECRETS.at(-1);

/** Who is running this: words that must not appear in a public repository. */
export function identityWords() {
  const words = new Set();
  const add = (value) => {
    for (const part of String(value ?? '').split(/[\s@._+-]+/)) {
      if (part.length >= 4 && !GENERIC_NAMES.has(part.toLowerCase())) words.add(part.toLowerCase());
    }
  };
  add(os.userInfo().username);
  add(os.hostname());
  for (const key of ['user.name', 'user.email']) {
    try {
      add(git('config', '--get', key).trim());
    } catch {
      // not set
    }
  }
  // The GitHub handle in the plugin manifest is public on purpose.
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, '.claude-plugin', 'plugin.json'), 'utf8'));
  words.delete(String(manifest.author?.name ?? '').toLowerCase());
  for (const generic of ['gmail', 'outlook', 'yahoo', 'hotmail', 'icloud', 'github', 'noreply', 'users', 'local', 'desktop', 'laptop']) words.delete(generic);
  return [...words];
}

/** Every committed change, as [file, added line] pairs. */
function historyLines() {
  const out = [];
  let file = null;
  for (const line of git('log', '--all', '-p', '--format=', '--no-color', '--no-ext-diff').split('\n')) {
    if (line.startsWith('diff --git ')) file = line.split(' b/').pop();
    else if (line.startsWith('+') && !line.startsWith('+++')) out.push([file, line.slice(1)]);
  }
  return out;
}

function trackedLines() {
  const out = [];
  for (const file of git('ls-files').split('\n').filter(Boolean)) {
    const full = path.join(ROOT, file);
    if (!fs.existsSync(full) || BINARY.test(file)) continue;
    fs.readFileSync(full, 'utf8').split('\n').forEach((line) => out.push([file, line]));
  }
  return out;
}

function checkLine(file, line, words, extraNames, handle) {
  const found = [];
  // The public GitHub handle may appear (it is in the manifests on purpose); everything else may not.
  const lower = handle ? line.toLowerCase().split(handle).join(' ') : line.toLowerCase();
  // Lock files hold integrity hashes that look like keys but are not.
  if (!/(^|\/)package-lock\.json$/.test(file ?? '')) {
    for (const pattern of SECRETS.filter((p) => p !== KEY_VALUE || !/\.(m?js|ts)$/.test(file ?? ''))) {
      const match = line.match(pattern);
      if (match && !KNOWN_FAKES.some((fake) => line.includes(fake) || match[0].includes(fake))) found.push(`looks like a key: ${match[0].slice(0, 24)}…`);
    }
  }
  for (const match of line.match(new RegExp(EMAIL.source, 'g')) ?? []) {
    if (!SAFE_EMAIL.test(match)) found.push(`an email address: ${match.replace(/^(.).*@/, '$1…@')}`);
  }
  for (const pattern of PERSONAL_PATHS) {
    const match = line.match(pattern);
    if (match) found.push(`a personal path: ${match[0]}`);
  }
  for (const word of words) if (lower.includes(word)) found.push('the name of the person or computer running this scan');
  for (const name of extraNames) if (lower.includes(name)) found.push(`one of your project names: ${name}`);
  return found;
}

/** Everything that would be a problem if this repository were public. */
export function scanRepository({ deep = false } = {}) {
  const findings = [];
  for (const file of git('ls-files').split('\n').filter(Boolean)) {
    if (!PUBLISHED_MEDIA.has(file) && FORBIDDEN_FILES.some((pattern) => pattern.test(file))) findings.push({ where: file, what: 'a file that must not be published' });
  }
  const words = identityWords();
  const handle = String(JSON.parse(fs.readFileSync(path.join(ROOT, '.claude-plugin', 'plugin.json'), 'utf8')).author?.name ?? '').toLowerCase();
  let extraNames = [];
  if (deep) {
    try {
      const stats = JSON.parse(fs.readFileSync(path.join(os.homedir(), 'wrapped', 'stats.json'), 'utf8'));
      extraNames = stats.privateNames.filter(isBlockable).map((n) => n.toLowerCase()).filter((n) => n.length >= 5 && n !== handle && !['claudify-wrapped', 'claude_code_wrapped'].includes(n));
    } catch {
      // no saved scan
    }
  }
  const seen = new Set();
  const messages = git('log', '--all', '--format=%B').split('\n').map((line) => ['commit messages', line]);
  for (const [source, lines] of [['now', trackedLines()], ['history', historyLines()], ['log', messages]]) {
    for (const [file, line] of lines) {
      for (const what of checkLine(file, line, words, extraNames, handle)) {
        const key = `${file}|${what}`;
        if (seen.has(key)) continue;
        seen.add(key);
        findings.push({ where: `${file} (${source})`, what });
      }
    }
  }
  return findings;
}

/** Who appears as author or committer: public once pushed. Reported, not judged. */
export function commitIdentities() {
  return [...new Set(git('log', '--all', '--format=%ae%n%ce').split('\n').filter(Boolean))];
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const findings = scanRepository({ deep: process.argv.includes('--deep') });
  console.log(findings.length ? findings.map((f) => `✘ ${f.where}: ${f.what}`).join('\n') : '✔ Nothing private found in the files or their history.');
  const ids = commitIdentities();
  console.log(`\nAddresses in commit metadata (public once pushed): ${ids.map((e) => e.replace(/^(.).*@/, '$1…@')).join(', ')}`);
  process.exitCode = findings.length ? 1 : 0;
}

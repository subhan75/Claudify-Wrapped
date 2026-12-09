// What must never leave the machine: keys, emails, links, paths and private names.
// Used by the checker for Claude's lines, and by the share screen for the user's own edits.

export const SECRETS = [
  /\b(?:sk|pk|rk)-[A-Za-z0-9_-]{16,}/,
  /\bgh[pousr]_[A-Za-z0-9]{20,}/,
  /\bAKIA[0-9A-Z]{16}\b/,
  /\bAIza[0-9A-Za-z_-]{30,}/,
  /\bxox[abprs]-[A-Za-z0-9-]{10,}/,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/,
  /\b[A-Fa-f0-9]{32,}\b/,
  /\b[A-Za-z0-9+/_-]{40,}={0,2}(?![A-Za-z0-9])/,
  /\b(?:password|passwd|secret|token|api[_-]?key)\s*[:=]\s*\S+/i,
];

export const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/;

export const URL_LIKE = [
  /\b(?:https?:\/\/|www\.)\S+/i,
  /\b[a-z0-9-]+\.(?:com|io|dev|app|net|org|ai|co|me|xyz|sh|gg)\b/i,
];

export const PATHS = [
  /[A-Za-z]:\\\S+/, // C:\Users\...
  /(?:^|[\s(])~?\/[\w.-]+(?:\/[\w.-]+)+/, // /home/me/app or ~/app/src
  /[\w.-]+\/[\w.-]+\.[A-Za-z0-9]{1,6}\b/, // src/index.js
  /\b\w+\\\w+(?:\\\w+)*\.\w+/, // src\index.js
];

// A bare file name is fine on a private slide, not on anything Claude writes for sharing.
export const FILE_NAME =
  /\b[\w-]+\.(?:js|jsx|ts|tsx|py|rb|go|rs|java|cs|cpp|json|md|html|css|sql|ya?ml|toml|sh|ps1|env|lock)\b/i;

// Common words that are also repository names: banning them would ban ordinary English.
// Includes the plain words that sub-folders are usually called: a project folder is private, "src" is not.
export const COMMON_NAMES = new Set([
  'code', 'app', 'apps', 'api', 'web', 'site', 'sites', 'test', 'tests', 'demo', 'docs', 'doc', 'tool', 'tools', 'bot', 'agent',
  'project', 'projects', 'main', 'work', 'repo', 'src', 'lib', 'libs', 'pages', 'page', 'components', 'component', 'services',
  'service', 'frontend', 'backend', 'front', 'back', 'labs', 'lab', 'skills', 'skill', 'composition', 'packages', 'package',
  'site packages', 'scripts', 'script', 'utils', 'util', 'assets', 'static', 'public', 'config', 'configs', 'server', 'client',
  'build', 'dist', 'core', 'common', 'shared', 'modules', 'module', 'models', 'views', 'routes', 'hooks', 'styles', 'examples',
  'example', 'samples', 'sample', 'tmp', 'temp', 'data', 'ui', 'ux', 'cli', 'sdk', 'node', 'python', 'java', 'react', 'vue',
  'notes', 'playground', 'sandbox', 'experiments', 'frontend app', 'backend api', 'mobile', 'desktop', 'admin', 'dashboard',
]);

export const nameKey = (name) => name.toLowerCase().replace(/[\s_-]+/g, ' ').trim();

const normaliseName = (name) => name.toLowerCase().replace(/[\s_-]+/g, ' ').trim();

const usable = (name) => {
  const plain = normaliseName(name);
  return plain.length >= 3 && !COMMON_NAMES.has(plain);
};

/** False for names that are ordinary words, which are never blocked. */
export const isBlockable = usable;

/** The names from the list that appear in the text, ignoring case and _ - or space differences. */
export function findPrivateNames(text, names) {
  const flat = ` ${normaliseName(text.replace(/[^\w\s-]/g, ' '))} `;
  return names.filter((name) => usable(name) && flat.includes(` ${normaliseName(name)} `));
}

const globally = (pattern) => new RegExp(pattern.source, pattern.flags.includes('g') ? pattern.flags : `${pattern.flags}g`);
const escape = (word) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Takes out anything that must not be shared. Returns the clean text and what was taken out,
 * so the person can see it. Safe to run twice: the second run finds nothing.
 */
export function scrubShare(text, privateNames = []) {
  const removed = [];
  let out = String(text ?? '');
  const cut = (kind, pattern, replacement) => {
    out = out.replace(globally(pattern), (found) => {
      removed.push({ kind, found: found.trim().slice(0, 40) });
      return replacement;
    });
  };
  SECRETS.forEach((pattern) => cut('key or password', pattern, ''));
  cut('email address', EMAIL, '');
  URL_LIKE.forEach((pattern) => cut('link', pattern, ''));
  PATHS.forEach((pattern) => cut('file path', pattern, ' '));

  for (const name of privateNames.filter(usable)) {
    const words = normaliseName(name).split(' ').map(escape);
    const pattern = new RegExp(`(?<![\\w])${words.join('[\\s_-]+')}(?![\\w])`, 'gi');
    out = out.replace(pattern, (found) => {
      removed.push({ kind: 'private name', found });
      return 'a project';
    });
  }

  out = out
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/ +([.,!?;:])/g, '$1')
    .replace(/[ \t]+\n/g, '\n')
    .trim();
  return { text: out, removed };
}

/** A plain sentence for each kind of thing removed, e.g. "an email address". */
export function describeRemoved(removed) {
  const kinds = [...new Set(removed.map((item) => item.kind))];
  return kinds.map((kind) => `${removed.filter((item) => item.kind === kind).length} × ${kind}`);
}

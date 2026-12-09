import { languageOf } from './languages.js';
import { git } from './run.js';

const MARK = '\x01\x02commit\x02';

// Claude Code signs with noreply@anthropic.com; some setups change the address.
const CLAUDE_TRAILER =
  /^co-authored-by:\s*(?:.*<noreply@anthropic\.com>|claude(?:\s+(?:code|opus|sonnet|haiku|fable)\b[^<]*)?\s*<)/im;

export const isClaudeTagged = (message) => CLAUDE_TRAILER.test(message);

/** Length of the message itself, without trailers and tool signatures. */
export function writtenLength(message) {
  return message
    .split('\n')
    .filter((line) => !/^(co-authored-by|signed-off-by|claude-session):|^\W*generated with /i.test(line))
    .join('\n')
    .trim().length;
}

/** Parses "--numstat -z": "added deleted path", or an empty path followed by old and new names. */
function parseFiles(tokens) {
  const files = [];
  for (let i = 0; i < tokens.length; i += 1) {
    const match = tokens[i].replace(/^\n+/, '').match(/^(\d+|-)\t(\d+|-)\t(.*)$/s);
    if (!match) continue;
    let file = match[3];
    if (!file) {
      file = tokens[i + 2] ?? '';
      i += 2;
    }
    // Git reports "-" for binary files: they have no lines.
    files.push({
      file,
      added: match[1] === '-' ? 0 : Number(match[1]),
      deleted: match[2] === '-' ? 0 : Number(match[2]),
    });
  }
  return files;
}

export function parseLog(output) {
  return output
    .split(MARK)
    .filter(Boolean)
    .map((record) => {
      const [hash, date, email, message, ...rest] = record.split('\0');
      return { hash, time: Date.parse(date), email: email.toLowerCase(), message, files: parseFiles(rest) };
    });
}

// The '%x' escapes make git write the same bytes as MARK.
const FORMAT = '--format=%x01%x02commit%x02%H%x00%aI%x00%aE%x00%B%x00';

/**
 * Non-merge commits on branches, remotes and tags since a date, or null if git
 * cannot read the repository. "--all" is not used: it also lists stashes.
 */
export async function readCommits(repo, since, shallow = new Set()) {
  const log = (sinceOption) =>
    git(repo.dir, [
      'log',
      '--branches',
      '--remotes',
      '--tags',
      '--no-merges',
      '--ignore-missing',
      sinceOption,
      FORMAT,
      '--numstat',
      '-z',
      '--no-ext-diff',
      '--no-textconv',
      'HEAD',
      '--',
    ]);
  const from = new Date(since).toISOString();
  // Plain "--since" stops early when dates are out of order. Git before 2.37
  // lacks the filtering form, so fall back to reading everything.
  const output = (await log(`--since-as-filter=${from}`)) ?? (await log('--no-merges'));
  if (output === null) return null;

  return parseLog(output).map(({ hash, time, email, message, files }) => {
    const counted = shallow.has(hash) ? [] : files;
    const languages = {};
    for (const { file, added } of counted) {
      const language = languageOf(file);
      if (language && added) languages[language] = (languages[language] ?? 0) + added;
    }
    return {
      hash,
      time,
      email,
      tagged: isClaudeTagged(message),
      subject: message.split('\n')[0].trim(),
      messageLength: writtenLength(message),
      filesChanged: counted.length,
      added: counted.reduce((sum, f) => sum + f.added, 0),
      deleted: counted.reduce((sum, f) => sum + f.deleted, 0),
      languages,
    };
  });
}

// Rejects commit messages that credit an AI tool. Used by .githooks/commit-msg.
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';

// Anchored to the start of a line, so a subject such as
// "feat: detect Co-Authored-By trailers" stays allowed.
const BLOCKED = [
  /^\s*co-authored-by:.*(claude|anthropic)/i,
  /^\W*generated (with|by) .*claude/i,
  /^\s*claude-session:/i,
];

/** Returns the lines of a commit message that break the rule. */
export function findAttribution(message) {
  return message
    .split(/\r?\n/)
    .filter((line) => !line.startsWith('#') && BLOCKED.some((pattern) => pattern.test(line)));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const found = findAttribution(fs.readFileSync(process.argv[2], 'utf8'));
  if (found.length > 0) {
    console.error(`Commit rejected. Remove the AI attribution:\n  ${found.join('\n  ')}`);
    process.exit(1);
  }
}

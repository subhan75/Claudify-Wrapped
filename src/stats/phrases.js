// Lenient matching, by decision: the aim is a fun number, not a precise one.
// Labels say what was counted and never claim an exact quote.

const CORRECTIONS = [
  /^(no+|nope|nah)\b(?!\s+(need|problem|worries|rush|issues?)\b)/,
  /^(wrong|incorrect|stop|undo|revert)\b/,
  /\b(that|this|it)('?s| is| was)?\s+(still\s+)?(wrong|incorrect|not (right|correct|what))\b/,
  /\bstill\s+(not|broken|failing|wrong|the same|doesn'?t|does not|isn'?t)\b/,
  /\b(doesn'?t|does not|didn'?t|did not|isn'?t|is not)\s+work/,
  /\bnot working\b/,
  /\bnot what i\b/,
  /\bi (said|meant|asked)\b/,
  /\byou (forgot|missed|broke|didn'?t|did not|were supposed)\b/,
  /\bwhy (did|would|are) you\b/,
  /\btry again\b/,
];

const BUG_REPORT = /\b(bug|error|broken|fails?|failed|failing|crash(es|ed|ing)?|not working|doesn'?t work|fix)\b/i;

/** Only the opening of a prompt: long pasted material is not the user pushing back. */
export function isCorrection(text) {
  const opening = text.slice(0, 200).toLowerCase().replace(/’/g, "'").trim();
  return CORRECTIONS.some((pattern) => pattern.test(opening));
}

export const isBugReport = (text) => BUG_REPORT.test(text.slice(0, 500));

const countMatches = (text, pattern) => text.match(pattern)?.length ?? 0;

export const countPlease = (text) => countMatches(text, /\b(please|pls|plz)\b/gi);
export const countThanks = (text) => countMatches(text, /\b(thanks|thank you|thank u|thx)\b/gi);
export const countAbsolutelyRight = (text) =>
  countMatches(text, /\byou(['’]re| are) (absolutely|completely|totally|exactly|quite|so) right\b/gi);

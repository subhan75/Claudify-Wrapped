import crypto from 'node:crypto';
import { shapeProblem, slotOf, textsOf } from '../../web/narration.js';
import { findPrivateNames } from '../../web/safety.js';
import { badWords, EMAIL, FILE_NAME, PATHS, SECRETS, STOCK_PHRASES, URL_LIKE } from './patterns.js';

// Words allowed per piece of text: [fewest, most]. Over-long lines do not fit a card or a slide.
export const LIMITS = {
  day: [10, 60],
  relationship: [8, 50],
  saga: [15, 80],
  rating: [1, 8],
  strength: [5, 28],
  growth: [5, 35],
  item: [6, 40],
  hero: [3, 16],
  post: [100, 200],
  note: [50, 110],
  postscript: [5, 40],
};

// Everything that leaves the deck: the card line, the post, and the Dare versions.
const SHARE_SLOTS = new Set(['hero', 'post']);

const NUMBER_WORDS = new Map(Object.entries({
  two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
  thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20,
  thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90, hundred: 100, thousand: 1000,
  million: 1_000_000, billion: 1_000_000_000, twice: 2, thrice: 3, dozen: 12, dozens: 12,
}));

const words = (text) => text.trim().split(/\s+/).filter(Boolean);

/** "1,234" and "1234" are the same number. */
export function canonicalNumber(token) {
  const plain = token.replace(/,/g, '');
  return plain.includes('.') ? plain.replace(/0+$/, '').replace(/\.$/, '') : plain;
}

/** Every number written in digits, as it should be compared. */
export function numbersIn(text) {
  return (text.match(/\d+(?:,\d{3})*(?:\.\d+)?/g) ?? []).map(canonicalNumber);
}

/** Every word in a text that looks like a name for a quantity, with its value. */
function numberWordsIn(text) {
  return (text.toLowerCase().match(/[a-z]+/g) ?? []).filter((w) => NUMBER_WORDS.has(w)).map((w) => [w, NUMBER_WORDS.get(w)]);
}

/** A fingerprint of every run of four words, so prompts can be compared without keeping them. */
export function gramHashes(text, size = 4) {
  const tokens = text.toLowerCase().match(/[a-z0-9']+/g) ?? [];
  const hashes = new Set();
  for (let i = 0; i + size <= tokens.length; i += 1) {
    hashes.add(crypto.createHash('sha1').update(tokens.slice(i, i + size).join(' ')).digest('hex').slice(0, 10));
  }
  return hashes;
}

/**
 * Checks one piece of text. Returns a list of reasons; empty means it may be used.
 * piece: 'rating' | 'strength' | 'growth' | 'item' | a slot name.
 */
export function checkText(text, { piece, share = false, strict = false, guard }) {
  const reasons = [];
  const add = (rule, detail) => reasons.push({ rule, detail });

  const [fewest, most] = LIMITS[piece];
  const count = words(text).length;
  if (count < fewest) add('too short', `${count} words, needs at least ${fewest}`);
  if (count > most) add('too long', `${count} words, at most ${most}`);

  const allowed = new Set(guard.numbers.map(canonicalNumber));
  for (const number of new Set(numbersIn(text))) {
    if (!allowed.has(number)) add('invented number', `${number} is not one of the allowed numbers`);
  }
  for (const [word, value] of numberWordsIn(text)) {
    if (!allowed.has(String(value))) add('invented number', `"${word}" stands for ${value}, which is not an allowed number`);
  }

  if (SECRETS.some((pattern) => pattern.test(text))) add('secret', 'looks like a key or password');
  if (EMAIL.test(text)) add('email', 'contains an email address');
  if (URL_LIKE.some((pattern) => pattern.test(text))) add('link', 'contains a web address');
  if (PATHS.some((pattern) => pattern.test(text))) add('path', 'contains a file path');

  const bad = badWords(text);
  if (bad.profanity.length) add('profanity', bad.profanity.join(', '));
  if (bad.insults.length) add('insult', bad.insults.join(', '));
  if (STOCK_PHRASES.some((pattern) => pattern.test(text))) add('stock phrase', 'sounds like every other post');
  if ((text.match(/(?:^|\s)#\w+/g) ?? []).length > 2) add('hashtags', 'at most 2');

  if (share || strict) {
    for (const name of findPrivateNames(text, guard.privateNames)) add('private name', `"${name}" must not leave the deck`);
    if (FILE_NAME.test(text)) add('file name', 'a file name must not leave the deck');
  }
  if (strict) {
    const grams = gramHashes(text);
    const shared = [...grams].filter((hash) => guard.promptGrams.includes(hash));
    if (shared.length) add('copies a prompt', `${shared.length} run(s) of four words also appear in your prompts`);
  }
  return reasons;
}

const PIECE_OF = { 'next-year': 'item' };

/** Checks everything under one key. Returns reasons (empty if fine). */
export function checkKey(key, value, guard) {
  const slot = slotOf(key);
  const shape = shapeProblem(slot, value);
  if (shape) return [{ rule: 'wrong shape', detail: shape }];

  const strict = key.startsWith('strict.');
  const share = SHARE_SLOTS.has(slot);
  const pieces = textsOf(slot, value);
  const reasons = [];
  pieces.forEach((text, index) => {
    const piece =
      slot === 'review' ? (index === 0 ? 'rating' : index === pieces.length - 1 ? 'growth' : 'strength') : (PIECE_OF[slot] ?? slot);
    for (const reason of checkText(text, { piece, share, strict, guard })) reasons.push({ ...reason, in: pieces.length > 1 ? text.slice(0, 40) : undefined });
  });
  return reasons;
}

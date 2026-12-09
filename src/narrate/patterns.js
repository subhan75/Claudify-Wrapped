// Patterns the checker (and the facts builder) use to spot things that must never
// leave the machine: keys, emails, links, paths, and words we do not print.

import { EMAIL, PATHS, SECRETS, URL_LIKE } from '../../web/safety.js';

export { EMAIL, FILE_NAME, PATHS, SECRETS, URL_LIKE } from '../../web/safety.js';

// Plain, short and on purpose: the product prints no profanity and no insults at the person.
const PROFANITY = [
  'fuck', 'fucking', 'fucked', 'shit', 'shitty', 'bullshit', 'bitch', 'bastard', 'asshole', 'ass', 'arse',
  'damn', 'goddamn', 'crap', 'piss', 'dick', 'cock', 'cunt', 'wtf', 'wanker', 'slut', 'whore', 'fck', 'fuk', 'sht',
];
const INSULTS = ['stupid', 'idiot', 'dumb', 'moron', 'loser', 'ugly', 'retard', 'retarded', 'worthless', 'pathetic'];

const LEET = { '@': 'a', $: 's', 0: 'o', 1: 'i', 3: 'e', 5: 's', 7: 't' };

/** Words from the text, with simple disguises (f*ck, sh1t) undone. */
function plainWords(text) {
  return text
    .toLowerCase()
    .replace(/[@$01357]/g, (c) => LEET[c])
    .replace(/(?<=\w)[*._-](?=\w)/g, '')
    .match(/[a-z']+/g) ?? [];
}

export function badWords(text) {
  const words = new Set(plainWords(text));
  return {
    profanity: PROFANITY.filter((w) => words.has(w)),
    insults: INSULTS.filter((w) => words.has(w)),
  };
}

export const STOCK_PHRASES = [
  /thrilled to (share|announce)/i, /excited to (share|announce)/i, /game[- ]changer/i,
  /humbled/i, /proud to announce/i, /delighted to (share|announce)/i, /unlock the power/i,
];

/** Removes anything secret-looking from text taken from the user's own words. */
export function scrubText(text) {
  let clean = String(text);
  for (const pattern of SECRETS) clean = clean.replace(new RegExp(pattern.source, `${pattern.flags.replace('g', '')}g`), '[removed]');
  clean = clean.replace(new RegExp(EMAIL.source, 'g'), '[removed]');
  for (const pattern of URL_LIKE) clean = clean.replace(new RegExp(pattern.source, `${pattern.flags.replace('g', '')}g`), '[removed]');
  for (const pattern of PATHS) clean = clean.replace(new RegExp(pattern.source, `${pattern.flags.replace('g', '')}g`), ' [removed]');
  return clean;
}

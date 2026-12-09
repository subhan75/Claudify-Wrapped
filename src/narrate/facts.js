import { heroLine, MODES, VOICE_MODES } from '../../web/lib.js';
import { SLOT_TYPES, VOICES } from '../../web/narration.js';
import { canonicalNumber, gramHashes, LIMITS, numbersIn } from './checker.js';
import { scrubText } from './patterns.js';

// How long the user's data is kept if they turn on "Make 2027 complete".
const RETENTION_DAYS = 400;

const VOICE_GUIDE = {
  celebrate: 'A proud manager at review time. Warm, specific and genuinely impressed. Praise what the numbers show, never more.',
  roast: 'A friendly coworker at the team offsite, writing a performance improvement plan. Tease habits with Claude only: corrections, late hours, commit messages. Never appearance, identity, employer, coworkers, or code quality as a measure of worth. Affectionate, never cruel.',
  spicy: 'Claude after two drinks at the holiday party, giving an unfiltered exit interview. Cheeky and candid, never crude: no profanity. Still fond of them underneath.',
};

const RULES = [
  'Write only from these facts. Do not invent events, causes or quotes.',
  'Use only the numbers listed in "numbers", written the way they are listed. No other digits. No number words (two, twice, dozen, hundred...) unless that number is listed. "one" and "once" are fine.',
  'The slots "hero" and "post", and everything under "strict", leave the deck. In them never name a project, repository, organisation or file, and never include a link, an email address, a path or a key.',
  'Everything under "strict" is used when the person has not seen it. It must not quote or closely paraphrase their prompts: use only numbers, the archetype and the badges.',
  'No profanity. No insults about the person.',
  'The three voices must say different things, not one sentence reworded.',
  'post: five beats in short lines: a hook that makes people curious, one specific moment, a surprising observation, a lesson for other builders, then a closing question. At most 2 hashtags. No links. Never "thrilled to share" or "game-changer". The install link goes in the first comment, so leave it out.',
  'shared.note: about 80 words about one real moment, signed "— Claude". It is the same for every mode, so write it once. spicy.postscript is a short P.S. for the spicy mode only.',
  'Return JSON only, in the shape of "schema".',
];

const SCHEMA = {
  shared: { note: 'text' },
  'celebrate | roast | spicy': {
    day: 'text', relationship: 'text', saga: 'text',
    review: { rating: 'a few words', strengths: ['text', 'text', 'text'], growth: 'text' },
    'next-year': ['text', 'text', 'text'], hero: 'text', post: 'text',
  },
  spicy_extra: { postscript: 'text' },
  strict: { 'celebrate | roast | spicy': { hero: 'text', post: 'text' } },
  note: 'Only write the keys listed under "slots" that are true. A slot that is false has no slide.',
};

const percent = (share) => Math.round(share * 100);

/** Everything a person typed that could end up in a line is scrubbed of keys, links and paths. */
const clean = (text) => scrubText(text).replace(/\s+/g, ' ').trim();

function cleanMoments(moments) {
  const { day, saga } = moments;
  return {
    day: day && { ...day, subjects: day.subjects.map(clean) },
    saga: saga && {
      ...saga,
      ...(saga.opening ? { opening: clean(saga.opening) } : {}),
      ...(saga.pushback ? { pushback: saga.pushback.map(clean) } : {}),
      ...(saga.subjects ? { subjects: saga.subjects.map(clean) } : {}),
    },
  };
}

/** Which slots this person's deck has. */
export function slotsFor(stats) {
  const rookie = stats.deck === 'rookie';
  return {
    day: Boolean(stats.moments.day) && !rookie,
    relationship: Boolean(stats.relationship) && !rookie,
    saga: Boolean(stats.moments.saga) && !rookie,
    review: !rookie,
    'next-year': Boolean(stats.nextYear.repeatedPrompts.length || stats.nextYear.unusedFeatures.length) && !rookie,
    hero: heroLine(stats) !== null,
    note: !rookie,
  };
}

function collectNumbers(value, found) {
  if (typeof value === 'number' && Number.isFinite(value)) found.add(canonicalNumber(String(value)));
  else if (typeof value === 'string') numbersIn(value).forEach((n) => found.add(n));
  else if (Array.isArray(value)) value.forEach((item) => collectNumbers(item, found));
  else if (value && typeof value === 'object') Object.values(value).forEach((item) => collectNumbers(item, found));
  return found;
}

/** The facts Claude writes from. Numbers and short, scrubbed moments: never whole conversations. */
export function buildFacts(stats) {
  const hero = heroLine(stats);
  const moments = cleanMoments(stats.moments);
  const facts = {
    year: stats.year,
    deck: stats.deck,
    coverage: { overall: stats.coverage.overall?.label ?? null, framing: stats.coverage.framing, quietMonths: stats.coverage.quietMonths },
    slots: slotsFor(stats),
    archetype: stats.archetype && { name: stats.archetype.name, hint: stats.archetype.hint?.name ?? null, evidence: stats.archetype.evidence },
    achievements: { unlocked: stats.achievements.unlocked.map((a) => a.name), unlockedCount: stats.achievements.unlocked.length, total: stats.achievements.total },
    ...(stats.headline && {
      headline: {
        ...stats.headline,
        share: undefined,
        sharePercent: stats.headline.share === undefined ? undefined : percent(stats.headline.share),
      },
    }),
    ...(stats.clock && { clock: { label: stats.clock.label, afterMidnightPercent: percent(stats.clock.afterMidnightShare) } }),
    ...(stats.stack && { stack: { languages: stats.stack.languages, repositories: stats.stack.repos } }),
    ...(stats.toolbox && { toolbox: stats.toolbox }),
    ...(stats.relationship && { relationship: { ...stats.relationship, argumentsWon: 0 } }),
    ...(stats.bill && { bill: { usd: Math.round(stats.bill.usd) } }),
    day: moments.day,
    saga: moments.saga,
    nextYear: { ...stats.nextYear, repeatedPrompts: stats.nextYear.repeatedPrompts.map((r) => ({ ...r, prompt: clean(r.prompt) })), keepSessionsForDays: RETENTION_DAYS },
    hero: hero && { text: hero.card, kind: hero.kind },
    verdictStamps: Object.fromEntries(VOICE_MODES.map((mode) => [mode, MODES[mode].stamp])),
    // Names of projects appear in "day", "saga" and "stack" for deck slides only.
    voices: VOICE_GUIDE,
    rules: RULES,
    limits: Object.fromEntries(Object.entries(LIMITS).map(([slot, [low, high]]) => [slot, `${low}-${high} words`])),
    schema: SCHEMA,
    slotTypes: SLOT_TYPES,
  };
  const numbers = [...collectNumbers({ ...facts, voices: undefined, rules: undefined, limits: undefined, schema: undefined }, new Set())]
    .sort((a, b) => Number(a) - Number(b));
  return JSON.parse(JSON.stringify({ ...facts, numbers }));
}

/** What the checker needs and Claude does not see: names to keep out, and fingerprints of the prompts. */
export function buildGuard(stats, facts, prompts) {
  const grams = new Set();
  for (const { text } of prompts) gramHashes(text).forEach((hash) => grams.add(hash));
  return {
    numbers: facts.numbers,
    privateNames: stats.privateNames,
    promptGrams: [...grams].sort(),
  };
}

export { VOICES };

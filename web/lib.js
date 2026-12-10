// Pure logic for the deck and the story card. No DOM here, so tests can run it directly.

import { scrubShare } from './safety.js';

export const MODES = {
  celebrate: { label: 'Celebrate', stamp: 'EXCEEDS EXPECTATIONS', document: 'Annual review' },
  roast: { label: 'Roast', stamp: 'PIP: 30 DAYS TO IMPROVE', document: 'Performance improvement plan' },
  spicy: { label: 'Spicy', stamp: 'WOULD NOT PAIR AGAIN (would pair again)', document: 'Exit interview' },
  dare: { label: 'Dare', stamp: 'OPENED IN PUBLIC', document: 'Sealed envelope' },
};

export const DARE_PHRASE = 'I DARE';
export const DARE_NOTE = "Posted on a dare. I haven't seen this yet.";

// The three voices Claude writes in. Dare is not a voice: it picks one of these at random.
export const VOICE_MODES = ['celebrate', 'roast', 'spicy'];

export const isMode = (mode) => Object.hasOwn(MODES, mode);
export const isVoice = (mode) => VOICE_MODES.includes(mode);

// ink on bg, accent on bg and muted on bg must all be readable (checked in tests).
export const PALETTES = {
  celebrate: { bg: '#F6EFDF', panel: '#EADFC2', ink: '#33290F', accent: '#80570A', muted: '#5F5233' },
  roast: { bg: '#2B2B2E', panel: '#3A3A3F', ink: '#F4F1EC', accent: '#FF7C6E', muted: '#BDB8AE' },
  spicy: { bg: '#0B0B0B', panel: '#1E1414', ink: '#F5F0F0', accent: '#FF4757', muted: '#B8ADAD' },
  // Sealed-envelope kraft paper, until the dice pick a voice.
  dare: { bg: '#D8B889', panel: '#C7A06B', ink: '#2A1C0A', accent: '#5C3A0E', muted: '#46301A' },
};

export const fmt = (n) => Number(n).toLocaleString('en-US');
export const fmtUsd = (n) =>
  `$${Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const fmtPercent = (share) => `${Math.round(share * 100)}%`;

export const FORMATS = { int: fmt, usd: fmtUsd, percent: fmtPercent };

/** WCAG contrast ratio between two #RRGGBB colours. */
export function contrast(a, b) {
  const luminance = (hex) => {
    const [r, g, bl] = [1, 3, 5].map((i) => {
      const channel = parseInt(hex.slice(i, i + 2), 16) / 255;
      return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

// ---- Which slides a deck has ------------------------------------------------

const FULL_DECK = [
  'receipt', 'headline', 'clock', 'day', 'stack', 'toolbox', 'relationship', 'saga',
  'bill', 'archetype', 'achievements', 'review', 'next-year', 'note', 'share',
];
const ROOKIE_DECK = ['receipt', 'headline', 'toolbox', 'archetype', 'achievements', 'nudge'];

const HAS_DATA = {
  headline: (s) => Boolean(s.headline),
  clock: (s) => Boolean(s.clock),
  day: (s) => Boolean(s.moments?.day),
  stack: (s) => Boolean(s.stack),
  toolbox: (s) => Boolean(s.toolbox),
  relationship: (s) => Boolean(s.relationship),
  saga: (s) => Boolean(s.moments?.saga),
  bill: (s) => Boolean(s.bill),
  archetype: (s) => Boolean(s.archetype),
  'next-year': (s) => Boolean(s.nextYear?.repeatedPrompts.length || s.nextYear?.unusedFeatures.length),
};

/** Slides in order. A slide whose data was not found is left out, never shown empty. */
export function deckFor(stats) {
  const ids = stats.deck === 'rookie' ? ROOKIE_DECK : FULL_DECK;
  return ids.filter((id) => (HAS_DATA[id] ? HAS_DATA[id](stats) : true));
}

// ---- Source badges ----------------------------------------------------------

const SOURCE_NAMES = { git: 'git', sessions: 'sessions', history: 'prompt history' };

function sourceKinds(id, stats) {
  switch (id) {
    case 'headline':
      if (stats.headline.commits !== undefined) return ['git'];
      return stats.headline.sessions !== undefined ? ['sessions'] : ['history'];
    case 'clock':
      return ['git', 'history'];
    case 'day':
    case 'stack':
      return ['git'];
    case 'toolbox':
    case 'bill':
      return ['sessions'];
    case 'relationship':
    case 'next-year':
      return ['history', 'sessions'];
    case 'saga':
      return stats.moments.saga.kind === 'session' ? ['history', 'sessions'] : ['git'];
    default:
      return [];
  }
}

/** "git · Mar 3 – Dec 7": every slide says which dates its numbers cover. */
export function sourceBadge(id, stats) {
  const found = sourceKinds(id, stats).filter((kind) => stats.coverage.sources[kind]);
  const parts = found.map((kind) => `${SOURCE_NAMES[kind]} · ${stats.coverage.sources[kind].label}`);
  if (parts.length) return parts.join(' / ');
  return stats.coverage.overall ? `coverage · ${stats.coverage.overall.label}` : 'no data found';
}

/** Position of a source's dates on a one-year timeline, as percentages. */
export function timelineBar(range, year) {
  const start = new Date(year, 0, 1).getTime();
  const span = new Date(year + 1, 0, 1).getTime() - start;
  const left = Math.max(0, ((range.from - start) / span) * 100);
  const right = Math.min(100, ((range.to - start) / span) * 100);
  return { left, width: Math.max(1, right - left) };
}

// ---- The hero line ----------------------------------------------------------

const MIN_CORRECTIONS_FOR_ARGUMENT = 10;

/**
 * The Relationship slide. With plenty of corrections it is the argument you keep
 * losing. With few, a number that is big for this person is funnier, so it
 * switches to a contrast.
 */
export function heroLine(stats) {
  const r = stats.relationship;
  if (!r) return null;
  if (r.corrections >= MIN_CORRECTIONS_FOR_ARGUMENT) {
    const lines = [`You corrected Claude ${fmt(r.corrections)} times.`];
    if (r.absolutelyRight > 0) lines.push(`Claude told you that you were right ${fmt(r.absolutelyRight)} times.`);
    lines.push('Arguments you won: 0');
    return { kind: 'argument', lines, card: `Arguments won against Claude: 0 of ${fmt(r.corrections)}` };
  }
  const commands = stats.toolbox?.commandsRun;
  if (r.prompts !== undefined && commands !== undefined) {
    const text = `${fmt(r.prompts)} prompts from you. ${fmt(commands)} commands run by Claude.`;
    return { kind: 'contrast', lines: [text], card: text };
  }
  if (r.prompts !== undefined) {
    const text = `${fmt(r.prompts)} prompts from you. ${fmt(r.corrections)} of them were corrections.`;
    return { kind: 'contrast', lines: [text], card: text };
  }
  return null;
}

// ---- The Bill ---------------------------------------------------------------

/** How many times the plan price the work would have cost, over the months covered. */
export function planMultiple(bill, monthlyPrice) {
  if (!bill || !(monthlyPrice > 0)) return null;
  const days = Math.floor((bill.to - bill.from) / 86_400_000) + 1;
  const months = Math.max(1, Math.round(days / 30.4375));
  return { multiple: Math.round((bill.usd / (monthlyPrice * months)) * 10) / 10, months };
}

// ---- The opening file -------------------------------------------------------

// Fixed lines, not Claude's: the narration is rarely ready when the page opens.
// None of them gives away a result.
const FILE_VOICE = {
  celebrate: { title: ['Your file is ', 'ready', '.'], stamp: 'HIGH POTENTIAL?', note: 'Be kind to them. They shipped a lot this year.' },
  roast: { title: ['HR would like ', 'a word', '.'], stamp: 'SEE ME', note: 'Bring tissues. The review is brutal.' },
  spicy: { title: ['Claude kept ', 'a file', ' on you.'], stamp: 'NO TAKE-BACKS', note: 'I remember every “just one more fix.”' },
};

/**
 * Everything the opening file shows. Numbers come from stats; results stay blacked out
 * with the page of the deck that reveals them. The first prompt is left out when the
 * share scrub would remove anything from it (a key, a path, a project name…).
 */
export function fileModel(stats, mode, ids) {
  const voice = FILE_VOICE[mode] ?? FILE_VOICE.celebrate;
  const pageOf = (id) => (ids.includes(id) ? ids.indexOf(id) + 1 : null);
  const file = stats.file ?? {};

  const fields = [
    { label: 'Subject', text: 'You' },
    { label: 'Handler', text: 'Claude' },
    { label: 'Observed', text: stats.coverage?.overall ? `${stats.coverage.overall.label}, ${stats.year}` : 'Not on record' },
  ];
  if (stats.totals?.activeDays !== undefined) fields.push({ label: 'Days active', number: stats.totals.activeDays });
  if (file.sessions !== undefined) fields.push({ label: 'Sessions', number: file.sessions });
  for (const [label, id] of [['Codename', 'archetype'], ['Assessment', 'review']]) {
    if (pageOf(id)) fields.push({ label, redacted: pageOf(id) });
  }

  let firstContact = null;
  if (file.firstPrompt) {
    const { removed } = scrubShare(file.firstPrompt.text, stats.privateNames ?? []);
    firstContact = {
      when: `${file.firstPrompt.label}, ${stats.year} · ${file.firstPrompt.time}`,
      text: removed.length ? null : file.firstPrompt.text,
    };
  }

  const hours = stats.clock ? stats.clock.grid.reduce((sum, row) => sum.map((n, h) => n + row[h]), Array(24).fill(0)) : null;
  return {
    title: voice.title,
    document: MODES[mode]?.document ?? MODES.celebrate.document,
    stamp: voice.stamp,
    note: voice.note,
    sessions: file.sessions,
    fields,
    year: stats.year,
    days: file.days ?? {},
    firstContact,
    hours: hours && hours.some(Boolean) ? hours : null,
    corrections: stats.relationship?.corrections !== undefined ? pageOf('relationship') : null,
    slides: ids.length,
  };
}

/** The year as a Monday-first grid of weeks: null before 1 January, then each day's 0–1 intensity. */
export function yearGrid(year, days) {
  const first = new Date(year, 0, 1);
  const lead = (first.getDay() + 6) % 7;
  const max = Math.max(1, ...Object.values(days));
  const cells = Array(lead).fill(null);
  const pad = (n) => String(n).padStart(2, '0');
  for (let date = new Date(first); date.getFullYear() === year; date.setDate(date.getDate() + 1)) {
    const count = days[`${year}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`] ?? 0;
    cells.push(count ? 0.2 + 0.8 * Math.sqrt(count / max) : 0);
  }
  return cells;
}

// ---- The story card ---------------------------------------------------------

/**
 * The card for Dare mode: the rolled voice's colours and numbers, Claude's prompt-free hero line,
 * the "opened in public" stamp, and the dare footer. Nothing else about it can be edited.
 */
export function dareCardModel(stats, voice, strictHero) {
  const base = cardModel(stats, voice);
  return {
    ...base,
    hero: strictHero || base.hero,
    stamp: MODES.dare.stamp,
    footer: 'Get your review: /claudify-wrapped',
    footerNote: DARE_NOTE,
  };
}

/** The year as cells for the card, with the count of active days, or null with no activity. */
function activityStrip(stats) {
  const days = stats.file?.days;
  if (!days || !Object.keys(days).length) return null;
  const count = stats.totals.activeDays;
  return { cells: yearGrid(stats.year, days), label: `${fmt(count)} active ${count === 1 ? 'day' : 'days'}` };
}

// ---- Badges on the card ------------------------------------------------------

/** The most badges the story card has room for. */
export const CARD_BADGES = 3;

/** Every badge the person can put on the card: earned ones strongest first, then everyday ones. */
export const allBadges = (achievements) => [...(achievements?.unlocked ?? []), ...(achievements?.everyday ?? [])];

/** The card's badges before the person chooses: the strongest, topped up with everyday ones. */
export const defaultBadgeIds = (achievements) => allBadges(achievements).slice(0, CARD_BADGES).map((badge) => badge.id);

/** The chosen badges in order: only earned ones, no repeats, never more than the card holds. */
export function badgesFor(achievements, ids) {
  const byId = new Map(allBadges(achievements).map((badge) => [badge.id, badge]));
  const chosen = (ids ?? defaultBadgeIds(achievements)).filter((id, index, list) => byId.has(id) && list.indexOf(id) === index);
  return chosen.slice(0, CARD_BADGES).map((id) => ({ id, name: byId.get(id).name, proof: byId.get(id).proof }));
}

/**
 * Everything on the card. Only numbers, the archetype and badges are used:
 * never a repository, a path or any of the user's words.
 * badgeIds: the badges the person chose, in order; leave it out for the default three.
 */
export function cardModel(stats, mode, narration, badgeIds) {
  const { totals, archetype, achievements, basis } = stats;
  const big = [];
  if (totals.lines !== undefined) big.push({ value: fmt(totals.lines), label: basis?.kind === 'claude' ? 'lines with Claude' : 'lines shipped' });
  if (totals.commits !== undefined) big.push({ value: fmt(totals.commits), label: 'commits' });
  big.push({ value: fmt(totals.activeDays), label: 'days' });
  const numbersHero = heroLine(stats);
  // Claude's own wording of the hero line, once it has been written and checked.
  const hero = numbersHero && { ...numbersHero, card: narration?.[mode]?.hero ?? numbersHero.card };
  const name = archetype ? archetype.name.toUpperCase() : null;
  const stamp = MODES[mode].stamp;
  return {
    // The deck already told the user which dates are covered, so the card carries none.
    header: `${stats.year} Wrapped`,
    archetype: name,
    subtitle: archetype?.hint ? `with a hint of ${archetype.hint.name.replace(/^The /, '')}` : null,
    big,
    hero: hero ? hero.card : null,
    badges: badgesFor(achievements, badgeIds).map(({ name, proof }) => ({ name, proof })),
    // The shape of the year, day by day. No dates: the card carries none.
    activity: activityStrip(stats),
    stamp,
    footer: 'Get your review: /claudify-wrapped',
  };
}

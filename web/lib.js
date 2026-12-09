// Pure logic for the deck and the story card. No DOM here, so tests can run it directly.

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

// ---- Loading screen ---------------------------------------------------------

const LAST_TEASER = {
  dare: 'Sealing the envelope. You will not get to peek.',
  celebrate: 'Deciding whether you exceeded expectations…',
  roast: 'Drafting your improvement plan…',
  spicy: 'Letting Claude say what it really thinks…',
};

/** Real teasers from the user's own data. None gives away a result. */
export function teasers(stats, mode) {
  const list = [];
  if (stats.relationship?.corrections !== undefined) list.push('Counting how many times you pushed back on Claude…');
  if (stats.moments?.day) {
    const { label } = stats.moments.day;
    list.push(`Looking at ${label}. What happened on ${label}?`);
  }
  if (stats.clock?.afterMidnightShare > 0) list.push('Some of this happened after midnight. We need to talk.');
  if (stats.archetype) list.push('Working out what kind of builder you are…');
  list.push(LAST_TEASER[mode]);
  return list;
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

/**
 * Everything on the card. Only numbers, the archetype and badge names are used:
 * never a repository, a path or any of the user's words.
 */
export function cardModel(stats, mode, narration) {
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
    badges: achievements.unlocked.slice(0, 3).map((badge) => badge.name),
    stamp,
    footer: 'Get your review: /claudify-wrapped',
  };
}

// What the share screen puts on the card and in the post: Claude's lines, the person's own
// edits on top, and the safety net over everything. Pure, so it can be tested without a page.

import { cardModel, defaultBadgeIds } from './lib.js';
import { scrubShare } from './safety.js';

// Longest the person can type in each field, so it always fits.
export const FIELD_LIMITS = { hero: 110, subtitle: 40, post: 1500 };

/** Names kept out of everything shared, minus the ones the person chose to allow. */
export const blockedNames = (stats, unhidden = new Set()) => stats.privateNames.filter((name) => !unhidden.has(name));

/** What each editable field holds before the person touches it. */
export function defaults(stats, mode, narration) {
  const model = cardModel(stats, mode, narration);
  return {
    hero: model.hero ?? '',
    subtitle: model.subtitle ?? '',
    badgeIds: defaultBadgeIds(stats.achievements),
    post: narration?.[mode]?.post ?? '',
  };
}

/**
 * The fields with the person's edits laid over Claude's lines. Badges are chosen, not typed:
 * `badgeIds` lists the earned badges to show, in order.
 */
export function fieldsFor(stats, mode, narration, edits = {}) {
  const base = defaults(stats, mode, narration);
  return {
    hero: edits.hero ?? base.hero,
    subtitle: edits.subtitle ?? base.subtitle,
    badgeIds: edits.badgeIds ?? base.badgeIds,
    post: edits.post ?? base.post,
  };
}

/** The card as it will be drawn and saved, with the safety net applied, and what it took out. */
export function finalCard(stats, mode, narration, edits, blocked) {
  const fields = fieldsFor(stats, mode, narration, edits);
  const base = cardModel(stats, mode, narration, fields.badgeIds);
  const removed = [];
  const clean = (text) => {
    const result = scrubShare(text, blocked);
    removed.push(...result.removed);
    return result.text;
  };
  const model = {
    ...base,
    hero: clean(fields.hero) || null,
    subtitle: clean(fields.subtitle) || null,
    // Badge words come from the rules, never from the person, but the net goes over them too.
    badges: base.badges.map(({ name, proof }) => ({ name: clean(name), proof: clean(proof) })),
  };
  return { model, removed };
}

/** The post as it will be saved and copied, with the safety net applied. */
export function finalPost(stats, mode, narration, edits, blocked) {
  const { post } = fieldsFor(stats, mode, narration, edits);
  const result = scrubShare(post, blocked);
  return { text: result.text, removed: result.removed };
}

const SHORT_NAME = (name) => name.replace(/^The /, '');

/** The one-line suggestion from the spec, to bring friends in. */
export const tagSuggestion = (stats) => (stats.archetype ? `Tag the dev who's definitely a ${SHORT_NAME(stats.archetype.name)}.` : null);

export const wordCount = (text) => text.trim().split(/\s+/).filter(Boolean).length;

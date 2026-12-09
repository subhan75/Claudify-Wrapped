// Dare mode keeps its state here, not in the page, so a refresh cannot re-roll the dice or
// skip a step: the voice is chosen once, and "I posted it" works only after a real post.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DARE_PHRASE, VOICE_MODES } from '../../web/lib.js';
import { getKey } from '../../web/narration.js';
import { checkText } from '../narrate/checker.js';

const readJson = (file) => {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
};

export function createDare({ outDir, roll = (count) => crypto.randomInt(count) }) {
  const state = { voice: null, cardSaved: false, posted: false, opened: false };

  /** The prompt-free lines for the rolled voice, or null until Claude has written them. */
  function strictLines() {
    if (!state.voice) return null;
    const narration = readJson(path.join(outDir, 'narration.json'));
    const facts = readJson(path.join(outDir, 'facts.json'));
    if (!narration || !facts?.slots) return null;
    const post = getKey(narration, `strict.${state.voice}.post`);
    const hero = getKey(narration, `strict.${state.voice}.hero`);
    if (typeof post !== 'string' || (facts.slots.hero && typeof hero !== 'string')) return null;
    return { post, hero: typeof hero === 'string' ? hero : null };
  }

  return {
    status() {
      const phase = state.opened ? 'opened' : state.posted ? 'posted' : state.voice ? 'rolled' : 'idle';
      if (phase === 'idle') return { state: phase };
      const lines = strictLines();
      // The hero line is drawn into the sealed card's pixels; the post text never leaves the server
      // until the person presses "Post it".
      return { state: phase, voice: state.voice, ready: Boolean(lines), hero: lines?.hero ?? null };
    },
    /** Rolls once. Returns the voice, or null when the phrase is not exactly what was asked for. */
    start(phrase) {
      if (phrase !== DARE_PHRASE) return null;
      state.voice ??= VOICE_MODES[roll(VOICE_MODES.length)];
      return state.voice;
    },
    started: () => state.voice !== null,
    voice: () => state.voice,
    markCardSaved: () => { state.cardSaved = true; },
    markPosted: () => { state.posted = true; },
    /** "I posted it" counts only once the card was saved and the post was handed over. */
    open() {
      if (!state.cardSaved || !state.posted) return false;
      state.opened = true;
      return true;
    },
    /**
     * The post to hand over: Claude's prompt-free one, checked once more against the guard.
     * Returns { text } or { problem }.
     */
    postText() {
      const lines = strictLines();
      if (!lines) return { problem: 'not ready: Claude has not finished writing it' };
      const guard = readJson(path.join(outDir, 'guard.json'));
      if (!guard) return { problem: 'not ready: the safety list is missing' };
      const reasons = checkText(lines.post, { piece: 'post', share: true, strict: true, guard });
      return reasons.length ? { problem: `unsafe: ${reasons.map((r) => r.rule).join(', ')}` } : { text: lines.post };
    },
  };
}

// What Claude writes, and where each piece goes. Shared by the checker, the
// server and the page, so all three agree on the shape.

export const VOICES = ['celebrate', 'roast', 'spicy'];

// How each kind of slot is shaped.
export const SLOT_TYPES = {
  day: 'text',
  relationship: 'text',
  saga: 'text',
  review: 'review', // { rating, strengths: [3], growth }
  'next-year': 'list', // three changes
  hero: 'text',
  post: 'text',
  note: 'text',
  postscript: 'text',
};

/**
 * The keys a deck needs, as "voice.slot". "slots" says which slides have data.
 * Lines under "strict" are the prompt-free versions used for Dare mode.
 */
export function requiredKeys(slots) {
  const keys = [];
  if (slots.note) keys.push('shared.note', 'spicy.postscript');
  for (const voice of VOICES) {
    for (const slot of ['day', 'relationship', 'saga', 'review', 'next-year', 'hero']) {
      if (slots[slot]) keys.push(`${voice}.${slot}`);
    }
    keys.push(`${voice}.post`);
    if (slots.hero) keys.push(`strict.${voice}.hero`);
    keys.push(`strict.${voice}.post`);
  }
  return keys;
}

export const slotOf = (key) => key.split('.').at(-1);

const pathOf = (key) => key.split('.');

export function getKey(object, key) {
  return pathOf(key).reduce((value, part) => value?.[part], object);
}

export function setKey(object, key, value) {
  const parts = pathOf(key);
  let node = object;
  for (const part of parts.slice(0, -1)) node = node[part] ??= {};
  node[parts.at(-1)] = value;
}

/** Every key present in a nested draft: "shared.note", "roast.day", "strict.spicy.post". */
export function keysIn(draft) {
  const found = [];
  const objectOf = (value) => (value && typeof value === 'object' && !Array.isArray(value) ? value : {});
  for (const group of ['shared', ...VOICES]) {
    for (const slot of Object.keys(objectOf(draft?.[group]))) found.push(`${group}.${slot}`);
  }
  for (const voice of VOICES) {
    for (const slot of Object.keys(objectOf(objectOf(draft?.strict)[voice]))) found.push(`strict.${voice}.${slot}`);
  }
  return found;
}

/** The pieces of text inside a value, so each can be checked on its own. */
export function textsOf(slot, value) {
  const type = SLOT_TYPES[slot];
  if (type === 'text') return [value];
  if (type === 'list') return value;
  return [value.rating, ...value.strengths, value.growth];
}

/** Null when the value has the right shape for its slot, otherwise a reason. */
export function shapeProblem(slot, value) {
  const type = SLOT_TYPES[slot];
  const isText = (item) => typeof item === 'string' && item.trim().length > 0;
  if (!type) return 'unknown slot';
  if (type === 'text') return isText(value) ? null : 'must be a non-empty string';
  if (type === 'list') {
    return Array.isArray(value) && value.length === 3 && value.every(isText) ? null : 'must be a list of exactly 3 strings';
  }
  const ok =
    value && typeof value === 'object' && isText(value.rating) && isText(value.growth) &&
    Array.isArray(value.strengths) && value.strengths.length === 3 && value.strengths.every(isText);
  return ok ? null : 'must be { rating, strengths: [3 strings], growth }';
}

/** What the deck shows for a slide in a voice, or undefined while it is still being written. */
export function narrationFor(narration, mode, id) {
  if (!narration) return undefined;
  if (id === 'note') {
    const note = narration.shared?.note;
    if (!note) return undefined;
    const postscript = mode === 'spicy' ? narration.spicy?.postscript : null;
    return postscript ? `${note}\n\n${postscript}` : note;
  }
  return narration[mode]?.[id];
}

/** Ready when every key the deck needs has been written. */
export function narrationStatus(narration, slots) {
  const needed = requiredKeys(slots);
  const have = needed.filter((key) => getKey(narration ?? {}, key) !== undefined).length;
  if (have === 0) return 'pending';
  return have === needed.length ? 'ready' : 'partial';
}

// The share screen: pick a voice, edit anything that goes on the card or in the post,
// read the warning, then save, copy, or hand off to LinkedIn. Nothing can be exported
// until the person has confirmed they checked it, and any edit asks them to check again.

import { renderCard } from './card-canvas.js';
import { h } from './dom.js';
import { MODES, PALETTES, VOICE_MODES } from './lib.js';
import { describeRemoved, isBlockable, nameKey } from './safety.js';
import { blockedNames, defaults, FIELD_LIMITS, finalCard, finalPost, tagSuggestion, wordCount } from './share-model.js';

export const COMPOSER_URL = 'https://www.linkedin.com/feed/?shareActive=true';
export const WARNING = 'These may quote your prompts. Check every card for client names, secrets or anything private.';

const THUMB_SCALE = 0.25;
const PREVIEW_SCALE = 0.4;

export const toBlob = (canvas) => new Promise((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('could not draw the card'))), 'image/png'));

function sized(canvas, scale, label) {
  canvas.style.setProperty('--w', `${1080 * scale}px`);
  canvas.style.setProperty('--h', `${1920 * scale}px`);
  canvas.setAttribute('aria-label', label);
  canvas.setAttribute('role', 'img');
  return canvas;
}

export function buildShare(ctx) {
  const state = (ctx.share ??= { edits: { celebrate: {}, roast: {}, spicy: {} }, unhidden: new Set(), confirmed: false, status: '' });
  const modes = VOICE_MODES;
  const edits = () => state.edits[ctx.mode];

  const preview = sized(h('canvas', { class: 'share-canvas', 'data-preview': '' }), PREVIEW_SCALE, `${MODES[ctx.mode].label} story card preview`);
  const thumbs = Object.fromEntries(modes.map((mode) => [mode, sized(h('canvas', { class: 'share-canvas', 'data-thumb': mode }), THUMB_SCALE, `${MODES[mode].label} card`)]));

  const status = h('p', { class: 'note', role: 'status', 'data-status': '' }, state.status);
  const removedNote = h('p', { class: 'note', 'aria-live': 'polite', 'data-removed': '' });
  const wordNote = h('p', { class: 'note' });

  // ---- fields ----
  const input = (id, label, limit, onChange, tag = 'input') => {
    const field = h(tag, { id, maxlength: limit, ...(tag === 'input' ? { type: 'text' } : { rows: '9' }) });
    field.addEventListener('input', () => onChange(field.value));
    return { field, row: h('div', { class: 'field' }, h('label', { for: id }, label), field) };
  };
  const touch = (change) => {
    change();
    state.confirmed = false;
    confirm.checked = false;
    redraw();
  };
  const hero = input('field-hero', 'Hero line on the card', FIELD_LIMITS.hero, (value) => touch(() => { edits().hero = value; }), 'textarea');
  hero.field.setAttribute('rows', '3');
  const subtitle = input('field-subtitle', 'Hint line under the archetype', FIELD_LIMITS.subtitle, (value) => touch(() => { edits().subtitle = value; }));
  const badgeCount = Math.min(3, ctx.stats.achievements.unlocked.length);
  const badges = Array.from({ length: badgeCount }, (_, index) =>
    input(`field-badge-${index}`, `Badge ${index + 1}`, FIELD_LIMITS.badge, (value) => touch(() => { (edits().badges ??= [])[index] = value; })),
  );
  const post = input('field-post', 'Your post', FIELD_LIMITS.post, (value) => touch(() => { edits().post = value; }), 'textarea');

  // ---- safety ----
  const confirm = h('input', { type: 'checkbox', id: 'confirm-checked' });
  confirm.addEventListener('change', () => {
    state.confirmed = confirm.checked;
    updateButtons();
  });
  const warning = h(
    'div', { class: 'warning', role: 'note', 'data-warning': '' },
    h('p', {}, WARNING),
    h('label', { class: 'check' }, confirm, ' I checked the card and the post.'),
  );

  // One switch per name, however it is spelled (Paper-Boat, Paper_Boat, paper boat).
  const groups = new Map();
  for (const name of ctx.stats.privateNames.filter(isBlockable)) {
    if (!groups.has(nameKey(name))) groups.set(nameKey(name), []);
    groups.get(nameKey(name)).push(name);
  }
  const unhide = groups.size
    ? h(
      'details', { class: 'unhide' },
      h('summary', {}, `Names kept out of everything you share (${groups.size})`),
      [...groups.values()].map((spellings) => {
        const box = h('input', { type: 'checkbox' });
        box.checked = spellings.every((name) => state.unhidden.has(name));
        box.addEventListener('change', () => touch(() => spellings.forEach((name) => (box.checked ? state.unhidden.add(name) : state.unhidden.delete(name)))));
        return h('label', { class: 'check' }, box, ` Allow “${spellings[0]}” in my card and post`);
      }),
    )
    : null;

  // ---- export ----
  const confirmedHeaders = { 'x-claudify-confirmed': 'yes' };
  const current = () => {
    const blocked = blockedNames(ctx.stats, state.unhidden);
    return { blocked, card: finalCard(ctx.stats, ctx.mode, ctx.narration, edits(), blocked), post: finalPost(ctx.stats, ctx.mode, ctx.narration, edits(), blocked) };
  };

  async function saveCard() {
    const saved = await ctx.api(`/api/export/card?mode=${ctx.mode}`, {
      method: 'POST', body: await toBlob(preview), headers: { 'content-type': 'image/png', ...confirmedHeaders },
    });
    return saved.path;
  }

  async function savePost() {
    const { blocked, post: result } = current();
    const allow = ctx.stats.privateNames.filter((name) => !blocked.includes(name));
    return ctx.api('/api/export/post', { method: 'POST', body: JSON.stringify({ mode: ctx.mode, text: result.text, allow, confirmed: true }) });
  }

  async function copy(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      post.field.focus();
      post.field.select();
      return false;
    }
  }

  const run = (action) => async () => {
    try {
      state.status = await action();
    } catch {
      state.status = 'That did not work. Nothing was shared.';
    }
    status.textContent = state.status;
  };

  const saveButton = h('button', { type: 'button', onclick: run(async () => `Saved the card to ${await saveCard()}`) }, 'Save card');
  const copyButton = h('button', {
    type: 'button',
    onclick: run(async () => {
      const saved = await savePost();
      return (await copy(saved.text)) ? `Copied your post. A copy is saved at ${saved.path}` : 'Select the post and copy it yourself: copying was blocked.';
    }),
  }, 'Copy post');
  const linkedinButton = h('button', {
    type: 'button',
    class: 'primary',
    onclick: run(async () => {
      // Opened inside the click so the browser allows it, then sent to LinkedIn once everything is saved.
      const popup = window.open('', '_blank');
      if (popup) popup.opener = null;
      try {
        const path = await saveCard();
        const saved = await savePost();
        const copied = await copy(saved.text);
        await ctx.api('/api/reveal', { method: 'POST', body: JSON.stringify({ mode: ctx.mode }) });
        if (popup) popup.location.href = COMPOSER_URL;
        return `Card saved at ${path}. ${copied ? 'Post copied.' : 'Copy the post yourself.'} Attach the card in LinkedIn, then paste your post.`;
      } catch (error) {
        popup?.close();
        throw error;
      }
    }),
  }, 'Post to LinkedIn');

  function updateButtons() {
    const hasPost = current().post.text.length > 0;
    saveButton.disabled = !state.confirmed;
    copyButton.disabled = !state.confirmed || !hasPost;
    linkedinButton.disabled = !state.confirmed || !hasPost;
  }

  // ---- drawing ----
  /** Puts Claude's lines in any field the person has not edited. */
  function syncFields() {
    const base = defaults(ctx.stats, ctx.mode, ctx.narration);
    const e = edits();
    const set = (element, edited, fallback) => {
      if (document.activeElement !== element || edited === undefined) element.value = edited ?? fallback;
    };
    set(hero.field, e.hero, base.hero);
    set(subtitle.field, e.subtitle, base.subtitle);
    badges.forEach(({ field }, index) => set(field, e.badges?.[index], base.badges[index] ?? ''));
    set(post.field, e.post, base.post);
    post.field.placeholder = base.post ? '' : 'Claude is still writing your post. It will appear here.';
  }

  function redraw() {
    syncFields();
    const blocked = blockedNames(ctx.stats, state.unhidden);
    for (const mode of modes) {
      const { model } = finalCard(ctx.stats, mode, ctx.narration, state.edits[mode], blocked);
      renderCard(thumbs[mode], model, PALETTES[mode]);
    }
    const { card, post: finished } = current();
    const report = renderCard(preview, card.model, PALETTES[ctx.mode]);
    preview.dataset.report = JSON.stringify(report);
    const removed = [...card.removed, ...finished.removed];
    removedNote.textContent = removed.length ? `Taken out before sharing: ${describeRemoved(removed).join(', ')}.` : '';
    wordNote.textContent = `${wordCount(finished.text)} words. A post around 120 to 180 words works well.`;
    updateButtons();
  }

  const suggestion = tagSuggestion(ctx.stats);
  const tag = suggestion
    ? h('p', { class: 'note' }, `${suggestion} `, h('button', {
      type: 'button',
      class: 'link',
      onclick: () => touch(() => {
        const text = post.field.value;
        edits().post = `${text}${text ? '\n\n' : ''}${suggestion}`;
      }),
    }, 'Add to my post'))
    : null;

  const reset = h('button', { type: 'button', onclick: () => touch(() => { state.edits[ctx.mode] = {}; }) }, 'Reset to Claude’s version');

  const element = h(
    'div', { class: 'share' },
    h('div', { class: 'mode-switch', role: 'group', 'aria-label': 'Voice' }, modes.map((mode) =>
      h('button', {
        type: 'button', 'data-mode-button': mode, 'aria-pressed': String(mode === ctx.mode),
        onclick: () => { state.confirmed = false; ctx.setMode(mode); },
      }, MODES[mode].label))),
    h('div', { class: 'thumbs' }, modes.map((mode) => h('figure', {}, thumbs[mode], h('figcaption', {}, MODES[mode].label)))),
    h('div', { class: 'share-grid' },
      h('div', { class: 'share-previews' }, preview),
      h('div', { class: 'share-editor' },
        hero.row, subtitle.row, badges.map((b) => b.row), post.row, wordNote, tag, reset, removedNote)),
    warning,
    unhide,
    h('div', { class: 'actions' }, saveButton, copyButton, linkedinButton),
    status,
  );

  ctx.shareRefresh = redraw;
  redraw();
  return element;
}

// The share screen: pick a voice, edit anything that goes on the card or in the post,
// read the warning, then save, copy, or hand off to LinkedIn. Nothing can be exported
// until the person has confirmed they checked it, and any edit asks them to check again.

import { renderCard } from './card-canvas.js';
import { h } from './dom.js';
import { allBadges, badgesFor, CARD_BADGES, MODES, PALETTES, VOICE_MODES } from './lib.js';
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
  // What the card is drawn from in a voice: its text edits plus the badges, which every voice shares.
  const cardEdits = (mode) => ({ ...state.edits[mode], badgeIds: state.badgeIds });

  const preview = sized(h('canvas', { class: 'share-canvas', 'data-preview': '' }), PREVIEW_SCALE, `${MODES[ctx.mode].label} story card preview`);
  const thumbs = Object.fromEntries(modes.map((mode) => [mode, sized(h('canvas', { class: 'share-canvas', 'data-thumb': mode }), THUMB_SCALE, `${MODES[mode].label} card`)]));

  const status = h('p', { class: 'note', role: 'status', 'data-status': '' }, state.status);
  const removedNote = h('p', { class: 'note', 'aria-live': 'polite', 'data-removed': '' });
  const wordNote = h('p', { class: 'note' });

  // ---- fields ----
  // Each card field says where its words sit on the card; `zone` names the part of the
  // preview that lights up while the person is editing it.
  const input = (id, label, limit, onChange, { tag = 'input', hint, zone } = {}) => {
    const field = h(tag, { id, maxlength: limit, ...(tag === 'input' ? { type: 'text' } : { rows: '9' }) });
    field.addEventListener('input', () => onChange(field.value));
    const text = hint ? [label, h('small', {}, ` · ${hint}`)] : label;
    return { field, row: h('div', { class: 'field', ...(zone ? { 'data-zone': zone } : {}) }, h('label', { for: id }, text), field) };
  };
  const touch = (change) => {
    change();
    state.confirmed = false;
    confirm.checked = false;
    redraw();
  };
  const hero = input('field-hero', 'Main line on the card', FIELD_LIMITS.hero, (value) => touch(() => { edits().hero = value; }),
    { tag: 'textarea', hint: 'the big sentence in the middle', zone: 'hero' });
  hero.field.setAttribute('rows', '3');
  const subtitle = input('field-subtitle', 'Line under your archetype', FIELD_LIMITS.subtitle, (value) => touch(() => { edits().subtitle = value; }),
    { hint: 'small text near the top', zone: 'subtitle' });
  // ---- badges: chosen and ordered, never typed ----
  // The choice is the same in every voice: badges are facts, not tone.
  const earned = allBadges(ctx.stats.achievements);
  const realCount = ctx.stats.achievements.unlocked.length;
  const chosenIds = () => badgesFor(ctx.stats.achievements, state.badgeIds).map((b) => b.id);
  const setBadges = (ids) => touch(() => { state.badgeIds = ids; });
  const picker = earned.length
    ? h('div', { class: 'picker', 'data-zone': 'badges', role: 'group', 'aria-labelledby': 'picker-title', 'data-picker': '' })
    : null;

  function pickRow(badge, chosen) {
    const at = chosen.indexOf(badge.id);
    const on = at >= 0;
    const box = h('input', { type: 'checkbox', id: `badge-${badge.id}`, 'data-key': `pick-${badge.id}` });
    box.checked = on;
    box.disabled = !on && chosen.length >= CARD_BADGES;
    box.addEventListener('change', () => setBadges(box.checked ? [...chosen, badge.id] : chosen.filter((id) => id !== badge.id)));
    const move = (by, symbol, label) => {
      const target = at + by;
      return h('button', {
        type: 'button', 'data-key': `${by < 0 ? 'up' : 'down'}-${badge.id}`, 'aria-label': `Move ${badge.name} ${label}`,
        disabled: target < 0 || target >= chosen.length,
        onclick: () => {
          const next = [...chosen];
          [next[at], next[target]] = [next[target], next[at]];
          setBadges(next);
        },
      }, symbol);
    };
    return h('div', { class: `pick${on ? ' on' : ''}`, 'data-badge': badge.id },
      box,
      h('label', { for: `badge-${badge.id}` },
        h('span', { class: 'pick-name' }, on ? h('span', { class: 'pos', 'aria-hidden': 'true' }, String(at + 1)) : null, badge.name),
        h('span', { class: 'pick-proof' }, badge.proof)),
      h('div', { class: 'moves' }, on ? [move(-1, '↑', 'up'), move(1, '↓', 'down')] : null));
  }

  function drawPicker() {
    if (!picker) return;
    const focused = document.activeElement?.dataset?.key;
    const chosen = chosenIds();
    const listed = (list) => list.filter((badge) => !chosen.includes(badge.id)).map((badge) => pickRow(badge, chosen));
    const more = listed(ctx.stats.achievements.unlocked);
    const everyday = listed(ctx.stats.achievements.everyday ?? []);
    const full = chosen.length >= CARD_BADGES;
    // Nested lists and gaps are flattened here, as h() does for its children.
    picker.replaceChildren(...[
      h('div', { class: 'picker-head' },
        h('h3', { id: 'picker-title' }, 'Your badges'),
        h('span', { class: 'count', 'data-badge-count': '' }, `${chosen.length} of ${CARD_BADGES} on the card${full && earned.length > chosen.length ? ' · untick one to swap' : ''}`)),
      h('p', { class: 'note' }, `${realCount ? `You earned ${realCount} ${realCount === 1 ? 'badge' : 'badges'}.` : 'No rare badges yet, so your everyday ones fill the card.'} Tick up to ${CARD_BADGES} to show, and use the arrows to set their order.`),
      h('p', { class: 'group-label' }, 'On your card'),
      chosen.length ? chosen.map((id) => pickRow(earned.find((badge) => badge.id === id), chosen)) : h('p', { class: 'note' }, 'None yet. Tick a badge below.'),
      more.length ? [h('p', { class: 'group-label' }, 'More you earned'), more] : null,
      everyday.length ? [h('p', { class: 'group-label' }, 'Everyday badges'), everyday] : null,
      h('button', { type: 'button', class: 'reset-badges', onclick: () => setBadges(undefined) }, 'Reset to the best three'),
    ].flat(Infinity).filter(Boolean));
    if (focused) picker.querySelector(`[data-key="${focused}"]:not(:disabled)`)?.focus();
  }
  const post = input('field-post', 'Your post', FIELD_LIMITS.post, (value) => touch(() => { edits().post = value; }), { tag: 'textarea' });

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
    return { blocked, card: finalCard(ctx.stats, ctx.mode, ctx.narration, cardEdits(ctx.mode), blocked), post: finalPost(ctx.stats, ctx.mode, ctx.narration, edits(), blocked) };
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
    set(post.field, e.post, base.post);
    post.field.placeholder = base.post ? '' : 'Claude is still writing your post. It will appear here.';
  }

  function redraw() {
    syncFields();
    drawPicker();
    const blocked = blockedNames(ctx.stats, state.unhidden);
    for (const mode of modes) {
      const { model } = finalCard(ctx.stats, mode, ctx.narration, cardEdits(mode), blocked);
      renderCard(thumbs[mode], model, PALETTES[mode]);
    }
    const { card, post: finished } = current();
    const report = renderCard(preview, card.model, PALETTES[ctx.mode]);
    preview.dataset.report = JSON.stringify(report);
    placeHighlight();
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

  // ---- which part of the card a field edits ----
  // Hovering or focusing a field outlines its words on the preview, using the zones the
  // card drawing reports (in card pixels, scaled to the preview's size on screen).
  const highlight = h('div', { class: 'zone-highlight', 'aria-hidden': 'true', hidden: '' }, h('span', {}, 'Editing this'));
  let activeZone = null;
  function placeHighlight() {
    const zone = activeZone && JSON.parse(preview.dataset.report || '{}').zones?.[activeZone];
    if (!zone) { highlight.hidden = true; return; }
    const scale = preview.clientWidth / preview.width;
    const pad = 10;
    Object.assign(highlight.style, {
      left: `${preview.offsetLeft + (zone.left - pad) * scale}px`,
      top: `${preview.offsetTop + (zone.top - pad) * scale}px`,
      width: `${(zone.right - zone.left + pad * 2) * scale}px`,
      height: `${(zone.bottom - zone.top + pad * 2) * scale}px`,
    });
    highlight.hidden = false;
  }
  const editorFields = [subtitle.row, hero.row, picker].filter(Boolean);
  for (const row of editorFields) {
    const on = () => { activeZone = row.dataset.zone; placeHighlight(); };
    const off = () => {
      if (row.contains(document.activeElement)) return;
      const focused = editorFields.find((other) => other.contains(document.activeElement));
      activeZone = focused?.dataset.zone ?? null;
      placeHighlight();
    };
    row.addEventListener('mouseenter', on);
    row.addEventListener('focusin', on);
    row.addEventListener('mouseleave', off);
    row.addEventListener('focusout', () => setTimeout(off));
  }

  // The post is not on the card: it gets its own section under it, labelled as the words
  // to paste alongside the card.
  const postSection = h('section', { class: 'post-section' },
    h('h2', { id: 'post-heading' },
      h('span', { class: 'step' }, 'Goes with your card'), ' ',
      h('label', { for: 'field-post' }, 'The post to share with your card')),
    h('p', { class: 'note' }, 'Not sure what to write? Use this. Copy it and paste it with the card when you post. Edit it as much as you like.'),
    post.field,
    h('div', { class: 'post-notes' }, wordNote, tag));

  const element = h(
    'div', { class: 'share' },
    h('div', { class: 'mode-row' },
      h('div', { class: 'mode-switch', role: 'group', 'aria-label': 'Voice' }, modes.map((mode) =>
        h('button', {
          type: 'button', 'data-mode-button': mode, 'aria-pressed': String(mode === ctx.mode),
          onclick: () => { state.confirmed = false; ctx.setMode(mode); },
        }, MODES[mode].label))),
      h('p', { class: 'mode-hint', 'data-mode-hint': '' },
        h('span', { class: 'arrow', 'aria-hidden': 'true' }, '←'),
        h('span', {}, h('b', {}, 'Same numbers, three verdicts.'), ' Try each voice.'))),
    h('div', { class: 'thumbs' }, modes.map((mode) => h('figure', {}, thumbs[mode], h('figcaption', {}, MODES[mode].label)))),
    h('div', { class: 'share-grid' },
      h('div', { class: 'share-previews' }, preview, highlight),
      h('div', { class: 'share-editor' },
        h('div', { class: 'editor-head' },
          h('h2', {}, 'Edit your card'),
          h('p', { class: 'note' }, 'Every box below is a line on the card. Type and the card updates as you go. ', h('span', { class: 'live' }, 'Live preview'))),
        subtitle.row, hero.row, reset, picker,
        h('p', { class: 'note' }, 'The archetype, numbers, badge proof lines and stamp come from your data, so they can’t be edited.'),
        removedNote)),
    postSection,
    warning,
    unhide,
    h('div', { class: 'actions' }, saveButton, copyButton, linkedinButton),
    status,
  );

  ctx.shareRefresh = redraw;
  redraw();
  return element;
}

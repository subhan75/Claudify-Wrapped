// Dare mode: the review is posted without the person seeing it. The real card is drawn off
// screen, and only a tiny, heavily blurred copy is ever shown, so there is nothing to un-blur.
// The post text stays on the server until "Post it" hands it over.

import { renderCard } from './card-canvas.js';
import { h } from './dom.js';
import { DARE_PHRASE, DARE_NOTE, MODES, PALETTES, VOICE_MODES, dareCardModel } from './lib.js';
import { COMPOSER_URL, toBlob } from './share.js';
import { narrationNodes } from './slides.js';

const SEALED_WIDTH = 14; // pixels. Far too few to read anything.
const SEALED_HEIGHT = 25;
const SHOW_SCALE = 0.25;
const darePermission = { 'x-claudify-dare': 'yes' };

/** Shrinks a canvas in halves, so every pixel of the result is an average: a true blur. */
function blurDown(source) {
  let current = source;
  while (current.width > SEALED_WIDTH * 2) {
    const next = document.createElement('canvas');
    next.width = Math.max(SEALED_WIDTH, Math.floor(current.width / 2));
    next.height = Math.max(SEALED_HEIGHT, Math.floor(current.height / 2));
    const c = next.getContext('2d');
    c.imageSmoothingQuality = 'high';
    c.drawImage(current, 0, 0, next.width, next.height);
    current = next;
  }
  const out = document.createElement('canvas');
  out.width = SEALED_WIDTH;
  out.height = SEALED_HEIGHT;
  out.getContext('2d').drawImage(current, 0, 0, SEALED_WIDTH, SEALED_HEIGHT);
  return out;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Runs the whole Dare flow inside root. When the person opens the full deck, onOpenDeck(voice) is called.
 */
export async function runDare(ctx, root, { reducedMotion, onOpenDeck }) {
  const show = (...nodes) => root.replaceChildren(h('section', { class: 'dare' }, ...nodes));

  async function intro() {
    const field = h('input', { id: 'dare-phrase', type: 'text', autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false' });
    const go = h('button', { type: 'button', class: 'primary', disabled: true }, 'Roll the dice');
    const problem = h('p', { class: 'note', role: 'alert' });
    field.addEventListener('input', () => { go.disabled = field.value !== DARE_PHRASE; });
    go.addEventListener('click', async () => {
      try {
        const { voice } = await ctx.api('/api/dare/start', { method: 'POST', body: JSON.stringify({ phrase: field.value }) });
        await roll(voice);
      } catch {
        problem.textContent = 'That did not work. Type it exactly as shown.';
      }
    });
    show(
      h('div', { 'data-dare': 'intro' },
        h('h1', {}, 'Dare mode'),
        h('p', { class: 'lead' }, 'Claude has written your review. You will not get to read it.'),
        h('p', { class: 'lead' }, `It will be posted unseen, with a note saying so. To say yes, type ${DARE_PHRASE}.`),
        h('label', { for: 'dare-phrase' }, `Type ${DARE_PHRASE} to continue`), field, go, problem),
    );
    field.focus();
  }

  async function roll(voice) {
    const dice = h('p', { class: 'dice', 'data-dice': '', 'aria-live': 'polite' }, '🎲');
    show(h('div', { 'data-dare': 'roll' }, h('h1', {}, 'Rolling for your voice…'), dice));
    if (!reducedMotion) {
      for (let i = 0; i < 12; i += 1) {
        dice.textContent = `🎲 ${MODES[VOICE_MODES[i % VOICE_MODES.length]].label}`;
        await sleep(110);
      }
    }
    dice.textContent = `🎲 ${MODES[voice].label}`;
    dice.dataset.voice = voice;
    await sleep(reducedMotion ? 0 : 600);
    await sealed(voice);
  }

  async function sealed(voice, alreadyPosted = false) {
    ctx.dareVoice = voice;
    for (const [name, value] of Object.entries(PALETTES[voice])) document.body.style.setProperty(`--${name}`, value);
    document.body.dataset.mode = voice;

    const picture = h('canvas', { class: 'sealed', 'data-sealed': '', role: 'img', 'aria-label': 'Your story card, sealed and blurred' });
    const status = h('p', { class: 'note', role: 'status', 'data-status': '' }, 'Sealing the envelope…');
    const postButton = h('button', { type: 'button', class: 'primary', disabled: true }, 'Post it');
    const postedButton = h('button', { type: 'button', hidden: !alreadyPosted }, 'I posted it');
    show(
      h('div', { 'data-dare': 'sealed' },
        h('h1', {}, `${MODES[voice].label}, sealed`),
        h('p', { class: 'lead' }, 'You cannot read this, and that is the point.'),
        picture, status, postButton, postedButton),
    );

    // Wait for Claude's prompt-free lines, then draw the real card off screen and keep only a blur.
    let info = await ctx.api('/api/dare');
    while (!info.ready) {
      await sleep(reducedMotion ? 300 : 1500);
      info = await ctx.api('/api/dare');
    }
    const real = document.createElement('canvas');
    renderCard(real, dareCardModel(ctx.stats, voice, info.hero), PALETTES[voice]);
    const blurred = blurDown(real);
    picture.width = blurred.width;
    picture.height = blurred.height;
    picture.getContext('2d').drawImage(blurred, 0, 0);
    picture.style.setProperty('--w', `${1080 * SHOW_SCALE}px`);
    picture.style.setProperty('--h', `${1920 * SHOW_SCALE}px`);
    status.textContent = alreadyPosted ? 'Already posted. Come back and tell me when it is up.' : 'Ready. One button.';
    postButton.disabled = false;

    postButton.addEventListener('click', async () => {
      postButton.disabled = true;
      // Opened inside the click so the browser allows it, and sent to LinkedIn once everything is saved.
      const popup = window.open('', '_blank');
      if (popup) popup.opener = null;
      try {
        const saved = await ctx.api('/api/export/card?mode=dare', {
          method: 'POST', body: await toBlob(real), headers: { 'content-type': 'image/png', ...darePermission },
        });
        const post = await ctx.api('/api/export/post', { method: 'POST', body: JSON.stringify({ mode: 'dare' }), headers: darePermission });
        let copied = true;
        try {
          await navigator.clipboard.writeText(post.text);
        } catch {
          copied = false;
        }
        await ctx.api('/api/reveal', { method: 'POST', body: JSON.stringify({ mode: 'dare' }) });
        if (popup) popup.location.href = COMPOSER_URL;
        status.textContent = copied
          ? `Card saved at ${saved.path}. The post is copied. Attach the card in LinkedIn and paste.`
          : `Card saved at ${saved.path}. Copying was blocked, so the post is saved at ${post.path}.`;
        postedButton.hidden = false;
      } catch {
        popup?.close();
        status.textContent = 'That did not work. Nothing was posted.';
        postButton.disabled = false;
      }
    });

    postedButton.addEventListener('click', async () => {
      try {
        await ctx.api('/api/dare/opened', { method: 'POST', body: JSON.stringify({}) });
        await open(voice, info.hero);
      } catch {
        status.textContent = 'Post it first, then tell me.';
      }
    });
  }

  async function open(voice, hero) {
    ctx.narration = await ctx.api('/api/narration');
    const card = document.createElement('canvas');
    const report = renderCard(card, dareCardModel(ctx.stats, voice, hero), PALETTES[voice]);
    card.dataset.report = JSON.stringify(report);
    card.style.setProperty('--w', `${1080 * 0.4}px`);
    card.style.setProperty('--h', `${1920 * 0.4}px`);
    card.classList.add('share-canvas');
    card.setAttribute('role', 'img');
    card.setAttribute('aria-label', 'The story card you posted');
    const review = ctx.narration?.[voice]?.review;
    const openDeck = h('button', { type: 'button', class: 'primary', onclick: () => onOpenDeck(voice) }, 'Open the whole deck');
    show(
      h('div', { 'data-dare': 'open' },
        h('h1', {}, 'Here is what you posted'),
        card,
        h('p', { class: 'note' }, DARE_NOTE),
        h('h2', { class: 'title' }, 'The review I didn’t let you see'),
        h('div', { class: 'narration-slot', 'data-bonus': '' }, review ? narrationNodes(review) : h('p', { class: 'narration pending' }, 'Claude is still writing this part…')),
        h('p', { class: 'stamp' }, MODES[voice].stamp),
        openDeck),
    );
  }

  // Pick up where the server says we are: a refresh must not skip or repeat a step.
  const status = await ctx.api('/api/dare');
  if (status.state === 'idle') return intro();
  if (status.state === 'opened') return open(status.voice, status.hero);
  return sealed(status.voice, status.state === 'posted');
}

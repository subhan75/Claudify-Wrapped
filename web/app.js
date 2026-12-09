import { runDare } from './dare.js';
import { h } from './dom.js';
import { deckFor, FORMATS, PALETTES, teasers } from './lib.js';
import { BUILDERS, fillNarration } from './slides.js';

// The server puts a one-time token in the address. It moves to this tab's own
// storage, so a refresh still works. It is only ever sent back to the server.
const token = location.hash.slice(1) || sessionStorage.getItem('claudify-token') || '';
if (token) sessionStorage.setItem('claudify-token', token);
history.replaceState(null, '', location.pathname);

const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const root = document.getElementById('app');

async function api(path, options = {}) {
  const { headers = {}, ...rest } = options;
  const response = await fetch(path, {
    ...rest,
    headers: { 'x-claudify-token': token, ...(typeof options.body === 'string' ? { 'content-type': 'application/json' } : {}), ...headers },
  });
  if (!response.ok) throw new Error(`${path}: ${response.status}`);
  return response.json();
}

/** Counts a number up from zero. The text ends as the real value either way. */
function countUp(element) {
  const final = Number(element.dataset.final);
  const format = FORMATS[element.dataset.format];
  if (reducedMotion || !Number.isFinite(final) || element.dataset.format === 'percent') {
    element.dataset.done = '1';
    return;
  }
  const start = performance.now();
  const step = (now) => {
    const progress = Math.min(1, (now - start) / 900);
    element.textContent = format(final * (1 - (1 - progress) ** 3));
    if (progress < 1) requestAnimationFrame(step);
    else {
      element.textContent = format(final);
      element.dataset.done = '1';
    }
  };
  requestAnimationFrame(step);
}

function startScreen(ctx, onStart) {
  const lines = teasers(ctx.stats, ctx.mode);
  const teaser = h('p', { class: 'teaser', role: 'status' }, lines[0]);
  let index = 0;
  const timer = setInterval(() => {
    index = (index + 1) % lines.length;
    teaser.textContent = lines[index];
  }, 3000);
  const button = h('button', { type: 'button', class: 'primary', onclick: () => { clearInterval(timer); onStart(); } }, 'Show me now');
  return h(
    'section', { class: 'start', 'data-screen': 'start' },
    h('h1', {}, 'Give me a moment. I’m reading your year.'),
    h('p', { class: 'lead' }, ctx.stats.coverage.framing),
    h('p', { class: 'note' }, ctx.stats.coverage.overall ? `Your Wrapped covers ${ctx.stats.coverage.overall.label}.` : 'I did not find any dates.'),
    teaser,
    button,
  );
}

function applyMode(mode) {
  document.body.dataset.mode = mode;
  for (const [name, value] of Object.entries(PALETTES[mode])) document.body.style.setProperty(`--${name}`, value);
}

function deck(ctx, ids, startAt = 0) {
  const slides = ids.map((id) => BUILDERS[id](ctx));
  let current = 0;
  const label = h('p', { class: 'position', 'aria-live': 'polite' });
  const previous = h('button', { type: 'button', 'aria-label': 'Previous slide', onclick: () => show(current - 1) }, '‹');
  const next = h('button', { type: 'button', 'aria-label': 'Next slide', onclick: () => show(current + 1) }, '›');

  function show(index) {
    current = Math.min(slides.length - 1, Math.max(0, index));
    slides.forEach((slide, i) => { slide.hidden = i !== current; });
    label.textContent = `${current + 1} / ${slides.length}`;
    previous.disabled = current === 0;
    next.disabled = current === slides.length - 1;
    ctx.slideIndex = current;
    for (const element of slides[current].querySelectorAll('[data-stat][data-final]:not([data-done])')) countUp(element);
  }

  for (const element of slides.flatMap((slide) => [...slide.querySelectorAll('[data-stat]')])) {
    element.dataset.final = element.textContent.replace(/[^0-9.]/g, '');
  }
  ctx.go = show;
  show(startAt);
  return h('div', { class: 'deck', 'data-screen': 'deck' }, slides, h('nav', { class: 'nav', 'aria-label': 'Slides' }, previous, label, next));
}

/** Claude writes while the person taps through. New lines appear in place, without a reload. */
function watchNarration(ctx) {
  const check = async () => {
    const next = await api('/api/narration').catch(() => null);
    if (next) {
      ctx.narration = next;
      fillNarration(root, ctx);
      ctx.shareRefresh?.();
    }
    if (next?.status !== 'ready') setTimeout(check, 2000);
  };
  setTimeout(check, 2000);
}

async function main() {
  const [session, stats, prefs, narration] = await Promise.all([
    api('/api/session'), api('/api/stats'), api('/api/prefs'), api('/api/narration'),
  ]);
  applyMode(session.mode);
  const ids = deckFor(stats);
  const features = session.features ?? {};
  const ctx = {
    stats,
    mode: session.mode,
    prefs,
    narration,
    api,
    features,
    slideIndex: 0,
    /** Switches the voice without a reload: colours, wording and the card all follow. */
    setMode(mode) {
      ctx.mode = mode;
      applyMode(mode);
      if (root.querySelector('[data-screen=deck]')) root.replaceChildren(deck(ctx, ids, ctx.slideIndex));
    },
    async savePlanPrice(planPrice) {
      ctx.prefs = await api('/api/prefs', { method: 'POST', body: JSON.stringify({ planPrice }) });
      return ctx.prefs.planPrice;
    },
  };
  addEventListener('keydown', (event) => {
    if (event.target.matches?.('input, textarea') || !ctx.go) return;
    if (event.key === 'ArrowRight') ctx.go(ctx.slideIndex + 1);
    if (event.key === 'ArrowLeft') ctx.go(ctx.slideIndex - 1);
  });
  if (session.mode === 'dare') {
    // Nothing of the review is built or shown until "I posted it".
    await runDare(ctx, root, {
      reducedMotion,
      onOpenDeck(voice) {
        ctx.mode = voice;
        applyMode(voice);
        root.replaceChildren(deck(ctx, ids));
        watchNarration(ctx);
      },
    });
    return;
  }
  const start = startScreen(ctx, () => root.replaceChildren(deck(ctx, ids)));
  root.replaceChildren(start);
  watchNarration(ctx);
}

main().catch(() => {
  root.replaceChildren(h('p', { class: 'error', role: 'alert' }, 'I could not load your data. Close this tab and run the command again.'));
});

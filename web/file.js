// The opening screen: a sealed "performance review" file. The person holds the seal to
// break it, the file opens and fills in from their own numbers, and a button leads on
// to the deck. Every number comes from stats; results stay blacked out until their slide.

import { h } from './dom.js';
import { fileModel, fmt, yearGrid } from './lib.js';

const NS = 'http://www.w3.org/2000/svg';
const HOLD_MS = 1300;

function svg(tag, attrs = {}, ...children) {
  const element = document.createElementNS(NS, tag);
  for (const [key, value] of Object.entries(attrs)) element.setAttribute(key, String(value));
  element.append(...children);
  return element;
}

const WAX = 'M60 4 C72 6 78 2 86 9 C95 13 102 14 106 24 C112 32 117 38 115 50 C118 60 114 68 113 76 C110 88 104 92 96 101 '
  + 'C88 108 80 114 66 115 C55 118 46 114 36 111 C26 106 18 101 12 90 C6 80 3 70 5 58 C4 46 8 38 13 29 C20 20 26 13 38 8 C46 4 52 6 60 4 Z';
const CRACKS = ['M60 6 L56 30 L64 44 L58 60', 'M58 60 L40 70 L30 92', 'M58 60 L78 72 L86 100', 'M64 44 L88 36 L108 30'];
const SIGNATURE = 'M4 30 C 10 4, 22 4, 18 26 S 30 34, 36 18 C 40 8, 44 30, 50 22 S 60 10, 64 24 C 66 32, 74 30, 78 18 '
  + 'C 80 12, 84 28, 90 24 S 100 14, 104 20 C 108 26, 116 26, 136 12';
const HALVES = ['polygon(0 0, 50% 0, 48% 50%, 30% 100%, 0 100%)', 'polygon(50% 0, 100% 0, 100% 100%, 30% 100%, 48% 50%)'];

function sealArt() {
  const whole = svg('svg', { class: 'seal-art', viewBox: '0 0 120 120', 'aria-hidden': 'true' },
    svg('defs', {}, svg('radialGradient', { id: 'file-wax', cx: '38%', cy: '32%', r: '70%' },
      svg('stop', { offset: '0', 'stop-color': '#D9473A' }),
      svg('stop', { offset: '.6', 'stop-color': '#A11F17' }),
      svg('stop', { offset: '1', 'stop-color': '#6E120C' }))),
    svg('path', { d: WAX, fill: 'url(#file-wax)' }),
    svg('circle', { cx: 60, cy: 60, r: 38, fill: 'none', stroke: '#6E120C', 'stroke-width': 3, opacity: 0.6 }),
    svg('circle', { cx: 60, cy: 60, r: 34, fill: 'none', stroke: '#E2665A', 'stroke-width': 1, opacity: 0.5 }),
    svg('text', { x: 60, y: 70, 'text-anchor': 'middle', class: 'seal-mark' }, 'CW'),
    ...CRACKS.map((d) => svg('path', { d, class: 'crack', pathLength: 1 })));
  const halves = HALVES.map((clip, i) => {
    const half = svg('svg', { class: `seal-half ${i ? 'r' : 'l'}`, viewBox: '0 0 120 120', 'aria-hidden': 'true' },
      svg('path', { d: WAX, fill: 'url(#file-wax)' }));
    half.style.clipPath = clip;
    return half;
  });
  return [h('span', { class: 'seal-ring', 'aria-hidden': 'true' }), whole, ...halves];
}

/** A number that rolls up like an old counter. Screen readers get the plain value. */
function odometer(value) {
  const text = fmt(value);
  const columns = [...text].map((ch) => (/\d/.test(ch)
    ? h('span', { class: 'odo-col', 'data-digit': ch }, Array.from({ length: 10 }, (_, d) => h('i', {}, String(d))))
    : h('span', { class: 'odo-sep' }, ch)));
  return h('span', { class: 'odo', 'data-value': text },
    h('span', { class: 'odo-digits', 'aria-hidden': 'true' }, columns),
    h('span', { class: 'sr-only' }, text));
}

export function fileScreen(ctx, { ids, reducedMotion, onOpen }) {
  const model = fileModel(ctx.stats, ctx.mode, ids);
  const timers = [];
  const later = (ms, fn) => timers.push(setTimeout(fn, reducedMotion ? 0 : ms));
  let stage = 'sealed';
  let holdFrame = 0;
  let holdStart = 0;

  // ---- the right-hand page: the report ----
  const typed = [];
  const counters = [];
  const fieldRows = model.fields.flatMap((field) => {
    let value;
    if (field.number !== undefined) {
      value = odometer(field.number);
      counters.push(value);
    } else if (field.redacted) {
      value = [h('span', { class: 'redact', 'aria-label': 'blacked out' }), h('span', { class: 'redact-note' }, `→ slide ${field.redacted}`)];
    } else {
      value = h('span', { 'data-type': field.text }, reducedMotion ? field.text : '');
      typed.push(value);
    }
    return [h('dt', {}, field.label), h('dd', { 'data-field': field.label }, value)];
  });

  const cells = yearGrid(model.year, model.days).map((v) => {
    const cell = h('i', { class: v === null ? 'blank' : '' });
    if (v) cell.style.setProperty('--v', v.toFixed(2));
    return cell;
  });

  const signature = h('div', { class: 'sig' }, 'Reviewer',
    svg('svg', { viewBox: '0 0 140 40', role: 'img', 'aria-label': 'Signed, Claude' }, svg('path', { d: SIGNATURE, pathLength: 1 })));
  const stampOne = h('div', { class: 'stamp s1', 'aria-hidden': 'true' }, 'REVIEWED');
  const stampTwo = h('div', { class: 'stamp s2', 'aria-hidden': 'true' }, model.stamp);
  const stampFinal = h('div', { class: 'stamp s3', 'aria-hidden': 'true' }, 'DECLASSIFIED');

  const sheet = h('article', { class: 'sheet main grain', 'aria-label': 'Your file' },
    h('div', { class: 'band' }, h('span', {}, 'CONFIDENTIAL · EYES ONLY'), h('span', { class: 'file-no' }, `FILE CW-${model.year}`)),
    h('h2', { class: 'doc-title' }, model.document),
    h('p', { class: 'doc-sub' }, model.sessions ? `Subject dossier · compiled by Claude from ${fmt(model.sessions)} sessions` : 'Subject dossier · compiled by Claude'),
    h('div', { class: 'rule' }),
    h('dl', { class: 'fields' }, fieldRows),
    h('p', { class: 'log-label' }, h('span', {}, 'Surveillance log'), h('span', {}, String(model.year))),
    h('div', { class: 'log', 'aria-hidden': 'true' }, cells),
    h('div', { class: 'stamps' }, stampOne, stampTwo),
    signature,
    stampFinal);

  // ---- the left-hand page: the evidence ----
  const promptLine = h('p', { class: 'typed' });
  const exhibits = [];
  if (model.firstContact) {
    exhibits.push(h('div', { class: 'exhibit a grain' }, h('span', { class: 'clip', 'aria-hidden': 'true' }),
      h('h4', {}, 'Exhibit A · First contact'),
      h('p', { class: 'when' }, model.firstContact.when),
      model.firstContact.text === null ? h('p', { class: 'typed withheld' }, 'Contents withheld.') : promptLine));
  }
  if (model.corrections) {
    exhibits.push(h('div', { class: 'exhibit c grain' },
      h('h4', {}, 'Exhibit C · Times you corrected Claude'),
      h('p', {}, h('span', { class: 'redact', 'aria-label': 'blacked out' }), h('span', { class: 'redact-note' }, `→ slide ${model.corrections}`))));
  }
  const bars = (model.hours ?? []).map((n, hour) => {
    const bar = h('i', { class: hour < 5 || hour > 21 ? 'night' : '' });
    bar.dataset.height = String(Math.round((n / Math.max(...model.hours)) * 100));
    return bar;
  });
  if (model.hours) {
    exhibits.push(h('div', { class: 'exhibit b grain' },
      h('h4', {}, 'Exhibit B · Known hours of activity'),
      h('div', { class: 'hours', 'aria-hidden': 'true' }, bars),
      h('div', { class: 'axis', 'aria-hidden': 'true' }, ['12am', '6am', 'noon', '6pm', '11pm'].map((t) => h('span', {}, t)))));
  }
  const sticky = h('div', { class: 'sticky' }, model.note, h('small', {}, '— C.'));
  const left = h('div', { class: 'left grain', 'aria-label': 'Evidence' }, h('div', { class: 'coffee', 'aria-hidden': 'true' }), exhibits, sticky);

  // ---- the cover ----
  const hint = h('p', { class: 'hint', id: 'file-hint', 'aria-live': 'polite' }, 'Press and hold the seal', h('small', {}, 'or hold Space'));
  const seal = h('button', { type: 'button', class: 'seal', 'aria-label': 'Break the seal (press and hold)', 'aria-describedby': 'file-hint' }, sealArt());
  const front = h('div', { class: 'face front' },
    h('span', { class: 'tab-label' }, `CW · ${model.year} · RESTRICTED`),
    h('div', { class: 'confidential' }, 'CONFIDENTIAL'),
    h('div', { class: 'label' }, h('b', {}, 'Performance Review'), `RE: YOU & CLAUDE · ${model.year}`),
    seal, hint);
  const cover = h('div', { class: 'cover' }, front, h('div', { class: 'face inside grain' }));

  const dossier = h('div', { class: 'dossier' }, h('div', { class: 'back' }), h('div', { class: 'sheet under grain' }), sheet, left, cover);
  const stageBox = h('div', { class: 'stage' }, dossier);

  const go = h('button', { type: 'button', class: 'go', onclick: () => leave(true) }, 'Read the full review', h('span', { 'aria-hidden': 'true' }, ' →'));
  const cta = h('div', { class: 'cta' }, go, h('p', {}, `${model.slides} slides with every detail · Enter works too`));
  const skip = h('button', { type: 'button', class: 'skip', onclick: () => leave(false) }, 'Skip to the review');
  const title = h('h1', { class: 'title' }, model.title[0], h('em', {}, model.title[1]), model.title[2]);
  const flash = h('div', { class: 'flash', 'aria-hidden': 'true' });

  const screen = h('section', { class: 'file', 'data-screen': 'start', 'data-stage': 'sealed' },
    h('div', { class: 'head' }, h('p', { class: 'eyebrow' }, `Claudify Wrapped · ${model.year}`), title),
    stageBox, cta, skip, flash);

  const setStage = (next) => { stage = next; screen.dataset.stage = next; };
  const setProgress = (p) => front.style.setProperty('--p', p.toFixed(3));
  const replay = (element, name) => { element.classList.remove(name); void element.offsetWidth; element.classList.add(name); };

  // ---- holding the seal ----
  function startHold() {
    if (stage !== 'sealed') return;
    setStage('holding');
    holdStart = performance.now();
    hint.replaceChildren('Keep holding…', h('small', {}, ' '));
    const step = (now) => {
      const t = Math.min(1, (now - holdStart) / HOLD_MS);
      setProgress(t * t * (3 - 2 * t));
      if (t < 1) holdFrame = requestAnimationFrame(step);
      else breakSeal();
    };
    holdFrame = requestAnimationFrame(step);
  }

  function cancelHold() {
    if (stage !== 'holding') return;
    cancelAnimationFrame(holdFrame);
    setStage('sealed');
    setProgress(0);
    hint.replaceChildren('Not quite. The seal is stubborn.', h('small', {}, 'hold a little longer'));
  }

  function breakSeal() {
    setStage('breaking');
    seal.classList.add('broken');
    hint.replaceChildren(' ', h('small', {}, ' '));
    replay(flash, 'go');
    replay(screen, 'shake');
    later(450, open);
  }

  // ---- the file opens and fills in ----
  function typeInto(element, text, speed) {
    let i = 0;
    element.classList.add('caret');
    const tick = () => {
      element.textContent = text.slice(0, ++i);
      if (i < text.length) timers.push(setTimeout(tick, speed + Math.random() * speed));
      else element.classList.remove('caret');
    };
    tick();
  }

  function sweepLog() {
    const start = performance.now();
    let shown = 0;
    const step = (now) => {
      if (!screen.isConnected) return;
      const upTo = Math.min(cells.length, Math.ceil(((now - start) / 2200) * cells.length));
      for (; shown < upTo; shown += 1) cells[shown].classList.add('on');
      if (shown < cells.length) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  function open() {
    setStage('open');
    setProgress(0);
    seal.disabled = true;
    dossier.classList.add('open');
    dossier.style.removeProperty('--rx');
    dossier.style.removeProperty('--ry');
    if (matchMedia('(max-width: 760px)').matches) later(0, () => { stageBox.style.paddingBottom = `${left.offsetHeight + 32}px`; });

    if (reducedMotion) {
      for (const el of typed) el.textContent = el.dataset.type;
      if (model.firstContact?.text) promptLine.textContent = model.firstContact.text;
      counters.forEach(roll);
      cells.forEach((cell) => cell.classList.add('on'));
      bars.forEach((bar) => { bar.style.height = `${bar.dataset.height}%`; });
      [signature, stampOne, stampTwo, sticky].forEach((el) => el.classList.add('done'));
      ready();
      return;
    }
    const base = 1100;
    typed.forEach((el, i) => later(base + i * 380, () => typeInto(el, el.dataset.type, 28)));
    if (model.firstContact?.text) later(base + 500, () => typeInto(promptLine, model.firstContact.text, 22));
    later(base + 1300, () => counters.forEach(roll));
    later(base + 1600, sweepLog);
    later(base + 2200, () => bars.forEach((bar, i) => { bar.style.transitionDelay = `${i * 35}ms`; bar.style.height = `${bar.dataset.height}%`; }));
    later(base + 3900, () => signature.classList.add('done'));
    later(base + 4900, () => stampOne.classList.add('done'));
    later(base + 5350, () => stampTwo.classList.add('done'));
    later(base + 5800, () => sticky.classList.add('done'));
    later(base + 6400, ready);
  }

  function roll(counter) {
    counter.querySelectorAll('.odo-col').forEach((col, i) => {
      col.style.transitionDelay = `${i * 90}ms`;
      col.style.transform = `translateY(-${Number(col.dataset.digit) * 10}%)`;
    });
  }

  function ready() {
    setStage('ready');
    cta.classList.add('on');
    go.focus({ preventScroll: true });
  }

  // ---- leaving for the deck ----
  function leave(withStamp) {
    if (stage === 'leaving') return;
    const wasReady = stage === 'ready';
    setStage('leaving');
    timers.forEach(clearTimeout);
    cancelAnimationFrame(holdFrame);
    removeEventListener('keydown', onKey);
    removeEventListener('keyup', onKeyUp);
    removeEventListener('pointermove', onTilt);
    if (!withStamp || !wasReady || reducedMotion) { onOpen(); return; }
    stampFinal.classList.add('done');
    replay(screen, 'shake');
    setTimeout(() => screen.classList.add('exit'), 650);
    setTimeout(onOpen, 1250);
  }

  // Space holds the seal from anywhere on the page (Enter too, when the seal has focus).
  // Other buttons keep their own Space behaviour.
  const holdKey = (event) => event.key === ' ' || (event.key === 'Enter' && event.target === seal);
  const onPage = (event) => event.target === document.body || event.target === seal;

  function onKey(event) {
    if (holdKey(event) && onPage(event) && (stage === 'sealed' || stage === 'holding')) {
      event.preventDefault();
      if (!event.repeat) startHold();
      return;
    }
    if (event.key === 'Enter' && stage === 'ready' && event.target === document.body) {
      event.preventDefault();
      leave(true);
    }
  }

  function onKeyUp(event) {
    if (holdKey(event) && onPage(event)) cancelHold();
  }

  // A gentle tilt toward the pointer while sealed. Held still over the seal, so it never slides away.
  function onTilt(event) {
    if (stage !== 'sealed' || event.target.closest?.('.seal')) return;
    dossier.style.setProperty('--ry', `${(event.clientX / innerWidth - 0.5) * 9}deg`);
    dossier.style.setProperty('--rx', `${(0.5 - event.clientY / innerHeight) * 6}deg`);
  }

  seal.addEventListener('pointerdown', (event) => {
    event.preventDefault();
    seal.setPointerCapture?.(event.pointerId);
    startHold();
  });
  seal.addEventListener('pointerup', cancelHold);
  seal.addEventListener('pointercancel', cancelHold);
  seal.addEventListener('contextmenu', (event) => event.preventDefault());
  addEventListener('keydown', onKey);
  addEventListener('keyup', onKeyUp);

  if (reducedMotion) {
    seal.classList.add('broken');
    open();
  } else {
    dossier.classList.add('idle');
    addEventListener('pointermove', onTilt);
  }
  return screen;
}

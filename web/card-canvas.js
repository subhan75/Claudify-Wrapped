// Draws the 1080 x 1920 story card. The preview on screen and the exported PNG come
// from this same function, so what you see is exactly what gets saved.

export const CARD_WIDTH = 1080;
export const CARD_HEIGHT = 1920;

const PAGE = { left: 90, width: 900, top: 90, bottom: 80 };
const BADGE = { height: 96, gap: 12, padX: 30, padY: 12, star: 58, name: 36, proof: 28 };
// The year strip: 53 week columns of 7 days.
const STRIP = { title: 'YOUR YEAR, DAY BY DAY', label: 26, labelGap: 12, grid: 88, gap: 3, columns: 53 };
STRIP.height = STRIP.label + STRIP.labelGap + STRIP.grid;
const STAMP_TILT = (-8 * Math.PI) / 180;
const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
const font = (weight, size) => `${weight} ${size}px ${FONT}`;

/** Greedy word wrap. A single word wider than the line is broken by characters, never allowed to overflow. */
function wrapLines(ctx, text, width) {
  const lines = [];
  let line = '';
  for (const word of text.split(/\s+/).filter(Boolean)) {
    let piece = word;
    while (ctx.measureText(piece).width > width) {
      let cut = piece.length - 1;
      while (cut > 1 && ctx.measureText(piece.slice(0, cut)).width > width) cut -= 1;
      if (line) lines.push(line);
      line = '';
      lines.push(piece.slice(0, cut));
      piece = piece.slice(cut);
    }
    const attempt = line ? `${line} ${piece}` : piece;
    if (ctx.measureText(attempt).width <= width) line = attempt;
    else {
      lines.push(line);
      line = piece;
    }
  }
  if (line) lines.push(line);
  return lines;
}

function ellipsize(ctx, text, width) {
  let out = text;
  while (out.length > 1 && ctx.measureText(`${out}…`).width > width) out = out.slice(0, -1);
  return `${out.trimEnd()}…`;
}

/** The largest size, from max down to min, at which the text fits the width in that many lines. */
function fit(ctx, text, { weight, max, min, width, maxLines }) {
  for (let size = max; size >= min; size -= 2) {
    ctx.font = font(weight, size);
    const lines = wrapLines(ctx, text, width);
    if (lines.length <= maxLines && lines.every((line) => ctx.measureText(line).width <= width)) return { size, lines };
  }
  ctx.font = font(weight, min);
  const lines = wrapLines(ctx, text, width);
  if (lines.length > maxLines) {
    lines.length = maxLines;
    lines[maxLines - 1] = ellipsize(ctx, lines[maxLines - 1], width);
  }
  return { size: min, lines };
}

/**
 * Draws the card into a 2D context and reports what it drew: where each part sits,
 * the font sizes chosen, and every piece of text. Tests and the safety checks use that report.
 */
export function drawCard(ctx, model, palette) {
  const zones = {};
  const texts = [];
  const fonts = {};
  const centre = CARD_WIDTH / 2;

  ctx.save();
  ctx.clearRect(0, 0, CARD_WIDTH, CARD_HEIGHT);
  ctx.fillStyle = palette.bg;
  ctx.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  let y = PAGE.top;

  /** Draws centred lines from y and records the zone they cover. */
  function lines(name, list, { size, weight, color, lineHeight, gap = 0, spacing = '0px' }) {
    ctx.font = font(weight, size);
    ctx.fillStyle = color;
    ctx.letterSpacing = spacing;
    let widest = 0;
    list.forEach((text, index) => {
      ctx.fillText(text, centre, y + index * lineHeight + lineHeight / 2);
      widest = Math.max(widest, ctx.measureText(text).width);
      texts.push(text);
    });
    ctx.letterSpacing = '0px';
    const height = list.length * lineHeight;
    zones[name] = { left: centre - widest / 2, right: centre + widest / 2, top: y, bottom: y + height };
    y += height + gap;
  }

  lines('header', [model.header], { size: 52, weight: 700, color: palette.muted, lineHeight: 62, gap: 32, spacing: '2px' });

  if (model.archetype) {
    const { size, lines: wrapped } = fit(ctx, model.archetype, { weight: 900, max: 132, min: 72, width: PAGE.width, maxLines: 2 });
    fonts.archetype = size;
    lines('archetype', wrapped, { size, weight: 900, color: palette.accent, lineHeight: Math.round(size * 1.04), gap: 22 });
  }

  if (model.subtitle) {
    const { size, lines: wrapped } = fit(ctx, model.subtitle, { weight: 400, max: 50, min: 30, width: PAGE.width, maxLines: 1 });
    lines('subtitle', wrapped, { size, weight: 400, color: palette.muted, lineHeight: Math.round(size * 1.25), gap: 36 });
  } else if (zones.archetype) {
    y += 24;
  }

  // The three big numbers share one size so the row looks even.
  const boxWidth = (PAGE.width - 60) / 3;
  const fitted = model.big.map((item) => fit(ctx, item.value, { weight: 700, max: 76, min: 30, width: boxWidth - 40, maxLines: 1 }));
  const valueSize = Math.min(...fitted.map((f) => f.size));
  fonts.big = valueSize;
  ctx.font = font(400, 32);
  const labels = model.big.map((item) => fit(ctx, item.label, { weight: 400, max: 32, min: 24, width: boxWidth - 40, maxLines: 2 }).lines);
  const boxHeight = 30 + Math.round(valueSize * 1.1) + 8 + Math.max(...labels.map((l) => l.length)) * 38 + 30;
  model.big.forEach((item, index) => {
    const left = PAGE.left + index * (boxWidth + 30);
    ctx.fillStyle = palette.panel;
    ctx.beginPath();
    ctx.roundRect(left, y, boxWidth, boxHeight, 28);
    ctx.fill();
    ctx.fillStyle = palette.ink;
    ctx.font = font(700, valueSize);
    ctx.fillText(item.value, left + boxWidth / 2, y + 30 + (valueSize * 1.1) / 2);
    ctx.fillStyle = palette.muted;
    ctx.font = font(400, 32);
    labels[index].forEach((label, row) => ctx.fillText(label, left + boxWidth / 2, y + 30 + valueSize * 1.1 + 8 + row * 38 + 19));
    texts.push(item.value, ...labels[index]);
  });
  zones.big = { left: PAGE.left, right: PAGE.left + PAGE.width, top: y, bottom: y + boxHeight };
  y += boxHeight + 36;

  if (model.hero) {
    const { size, lines: wrapped } = fit(ctx, model.hero, { weight: 800, max: 56, min: 44, width: PAGE.width, maxLines: 3 });
    fonts.hero = size;
    lines('hero', wrapped, { size, weight: 800, color: palette.ink, lineHeight: Math.round(size * 1.2), gap: 30 });
  }

  // Badges: one box each, the name in ink and the proof line, with the person's number, under it.
  if (model.badges.length) {
    const badgeTop = y;
    model.badges.forEach((badge) => {
      const textLeft = PAGE.left + BADGE.padX + BADGE.star;
      const textWidth = PAGE.width - BADGE.padX * 2 - BADGE.star;
      const name = fit(ctx, badge.name, { weight: 800, max: BADGE.name, min: 26, width: textWidth, maxLines: 1 });
      const proof = badge.proof ? fit(ctx, badge.proof, { weight: 400, max: BADGE.proof, min: 22, width: textWidth, maxLines: 1 }) : null;
      ctx.fillStyle = palette.panel;
      ctx.strokeStyle = palette.accent;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.roundRect(PAGE.left + 1.5, y + 1.5, PAGE.width - 3, BADGE.height - 3, 22);
      ctx.fill();
      ctx.globalAlpha = 0.55;
      ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.textAlign = 'left';
      ctx.fillStyle = palette.accent;
      ctx.font = font(700, 40);
      ctx.fillText('★', PAGE.left + BADGE.padX - 4, y + BADGE.height / 2);
      const nameY = proof ? y + BADGE.padY + BADGE.name / 2 + 2 : y + BADGE.height / 2;
      ctx.fillStyle = palette.ink;
      ctx.font = font(800, name.size);
      ctx.fillText(name.lines[0], textLeft, nameY);
      texts.push(name.lines[0]);
      if (proof) {
        ctx.fillStyle = palette.muted;
        ctx.font = font(400, proof.size);
        ctx.fillText(proof.lines[0], textLeft, y + BADGE.height - BADGE.padY - BADGE.proof / 2);
        texts.push(proof.lines[0]);
      }
      ctx.textAlign = 'center';
      y += BADGE.height + BADGE.gap;
    });
    y -= BADGE.gap;
    zones.badges = { left: PAGE.left, right: PAGE.left + PAGE.width, top: badgeTop, bottom: y };
    y += 28;
  }

  // The footer is pinned to the bottom; the stamp sits in the space between.
  // On a dare card the install line is smaller, with the dare note underneath it.
  const footer = fit(ctx, model.footer, { weight: 400, max: model.footerNote ? 30 : 36, min: 24, width: PAGE.width, maxLines: 2 });
  const note = model.footerNote ? fit(ctx, model.footerNote, { weight: 800, max: 40, min: 28, width: PAGE.width, maxLines: 2 }) : null;
  const footerLine = Math.round(footer.size * 1.35);
  const noteLine = note ? Math.round(note.size * 1.3) : 0;
  const footerHeight = footer.lines.length * footerLine + (note ? 16 + note.lines.length * noteLine : 0);
  const footerTop = CARD_HEIGHT - PAGE.bottom - footerHeight;

  // The activity strip is drawn only when the stamp still fits at a readable size under it.
  if (model.activity) {
    const room = footerTop - y - STRIP.height - 50;
    if (layoutStamp(ctx, model.stamp, room).fits) {
      drawStrip(ctx, model.activity, y, palette);
      texts.push(STRIP.title, model.activity.label);
      zones.activity = { left: PAGE.left, right: PAGE.left + PAGE.width, top: y, bottom: y + STRIP.height };
      y += STRIP.height;
    }
  }

  const available = footerTop - y - 50;
  const stamp = layoutStamp(ctx, model.stamp, available);
  const stampCentreY = y + 25 + available / 2;
  drawStamp(ctx, stamp, centre, stampCentreY, palette);
  fonts.stamp = stamp.size;
  texts.push(...stamp.lines);
  zones.stamp = stamp.bounds(centre, stampCentreY);

  y = footerTop;
  lines('footer', footer.lines, { size: footer.size, weight: 400, color: palette.muted, lineHeight: footerLine, gap: note ? 16 : 0 });
  if (note) lines('footerNote', note.lines, { size: note.size, weight: 800, color: palette.ink, lineHeight: noteLine });

  ctx.restore();
  return { zones, fonts, texts };
}

const STAMP = { border: 14, padX: 30, padY: 26 };
// Below this the stamp is too small to read at a quarter size.
const STAMP_MIN = 48;

/** Draws the year strip: a title and the count of active days, over one cell per day. */
function drawStrip(ctx, activity, top, palette) {
  ctx.save();
  ctx.font = font(700, STRIP.label);
  ctx.letterSpacing = '2px';
  ctx.fillStyle = palette.muted;
  ctx.textAlign = 'left';
  ctx.fillText(STRIP.title, PAGE.left, top + STRIP.label / 2);
  ctx.textAlign = 'right';
  ctx.fillText(activity.label.toUpperCase(), PAGE.left + PAGE.width, top + STRIP.label / 2);
  ctx.letterSpacing = '0px';
  const gridTop = top + STRIP.label + STRIP.labelGap;
  const cell = (PAGE.width - (STRIP.columns - 1) * STRIP.gap) / STRIP.columns;
  const size = Math.min(cell, (STRIP.grid - 6 * STRIP.gap) / 7);
  activity.cells.forEach((value, index) => {
    if (value === null) return;
    const column = Math.floor(index / 7);
    const row = index % 7;
    ctx.fillStyle = value ? mix(palette.panel, palette.accent, value) : palette.panel;
    ctx.beginPath();
    ctx.roundRect(PAGE.left + column * (cell + STRIP.gap), gridTop + row * (size + STRIP.gap), cell, size, 3);
    ctx.fill();
  });
  ctx.restore();
}

/** A colour part of the way from one hex colour to another. */
function mix(from, to, amount) {
  const rgb = (hex) => hex.slice(1).match(/../g).map((x) => parseInt(x, 16));
  const [a, b] = [rgb(from), rgb(to)];
  return `rgb(${a.map((value, i) => Math.round(value + (b[i] - value) * amount)).join(', ')})`;
}

/** Picks the biggest stamp text that fits the space, tilted, between the badges and the footer. */
function layoutStamp(ctx, text, available) {
  const innerWidth = PAGE.width - 2 * STAMP.border - 2 * STAMP.padX;
  const sin = Math.abs(Math.sin(STAMP_TILT));
  const cos = Math.cos(STAMP_TILT);
  let result = null;
  for (let size = 84; size >= 40; size -= 2) {
    ctx.font = font(900, size);
    let wrapped = wrapLines(ctx, text, innerWidth);
    // Too many lines at this size: try a smaller one. At the smallest size, cut it short instead.
    if (wrapped.length > 3 && size > 40) continue;
    if (wrapped.length > 3) wrapped = fit(ctx, text, { weight: 900, max: size, min: size, width: innerWidth, maxLines: 3 }).lines;
    const lineHeight = Math.round(size * 1.05);
    const height = wrapped.length * lineHeight + 2 * STAMP.padY + 2 * STAMP.border;
    const tiltedHeight = PAGE.width * sin + height * cos;
    result = { size, lines: wrapped, lineHeight, height, fits: false };
    if (wrapped.every((line) => ctx.measureText(line).width <= innerWidth) && tiltedHeight <= available) {
      result.fits = size >= STAMP_MIN;
      break;
    }
  }
  result.bounds = (cx, cy) => {
    const half = { w: PAGE.width / 2, h: result.height / 2 };
    const corners = [[-half.w, -half.h], [half.w, -half.h], [half.w, half.h], [-half.w, half.h]].map(([x, yy]) => [
      cx + x * Math.cos(STAMP_TILT) - yy * Math.sin(STAMP_TILT),
      cy + x * Math.sin(STAMP_TILT) + yy * Math.cos(STAMP_TILT),
    ]);
    const xs = corners.map((c) => c[0]);
    const ys = corners.map((c) => c[1]);
    return { left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys) };
  };
  return result;
}

function drawStamp(ctx, stamp, cx, cy, palette) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(STAMP_TILT);
  ctx.strokeStyle = palette.accent;
  ctx.lineWidth = STAMP.border;
  ctx.beginPath();
  ctx.roundRect(-PAGE.width / 2 + STAMP.border / 2, -stamp.height / 2 + STAMP.border / 2, PAGE.width - STAMP.border, stamp.height - STAMP.border, 20);
  ctx.stroke();
  ctx.fillStyle = palette.accent;
  ctx.font = font(900, stamp.size);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.letterSpacing = '2px';
  stamp.lines.forEach((line, index) => {
    ctx.fillText(line, 0, -((stamp.lines.length - 1) * stamp.lineHeight) / 2 + index * stamp.lineHeight);
  });
  ctx.letterSpacing = '0px';
  ctx.restore();
}

/** Sizes a canvas to the card and draws it. Returns the report from drawCard. */
export function renderCard(canvas, model, palette) {
  canvas.width = CARD_WIDTH;
  canvas.height = CARD_HEIGHT;
  return drawCard(canvas.getContext('2d'), model, palette);
}

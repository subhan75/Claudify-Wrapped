import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import {
  cardModel, contrast, deckFor, heroLine, MODES, PALETTES, VOICE_MODES, planMultiple, sourceBadge, teasers, timelineBar,
} from '../../web/lib.js';
import { at } from '../helpers/data.js';
import { fullStats, MALICIOUS, rookieStats, sessionsOnlyStats, withHostileText } from '../helpers/decks.js';

const webFile = (name) => fs.readFileSync(fileURLToPath(new URL(`../../web/${name}`, import.meta.url)), 'utf8');

test('every palette is readable: text 4.5:1 or better, big accent text 3:1', () => {
  for (const [mode, p] of Object.entries(PALETTES)) {
    assert.ok(contrast(p.ink, p.bg) >= 4.5, `${mode} ink on background`);
    assert.ok(contrast(p.muted, p.bg) >= 4.5, `${mode} muted on background`);
    assert.ok(contrast(p.accent, p.bg) >= 4.5, `${mode} accent on background`);
    assert.ok(contrast(p.ink, p.panel) >= 4.5, `${mode} ink on panel`);
    assert.ok(contrast(p.muted, p.panel) >= 4.5, `${mode} muted on panel`);
    assert.ok(contrast(p.accent, p.panel) >= 3, `${mode} accent on panel`);
  }
});

test('the three modes use the decided verdict stamps', () => {
  assert.deepEqual(VOICE_MODES, ['celebrate', 'roast', 'spicy']);
  assert.equal(MODES.dare.stamp, 'OPENED IN PUBLIC');
  assert.equal(MODES.celebrate.stamp, 'EXCEEDS EXPECTATIONS');
  assert.equal(MODES.roast.stamp, 'PIP: 30 DAYS TO IMPROVE');
  assert.equal(MODES.spicy.stamp, 'WOULD NOT PAIR AGAIN (would pair again)');
});

test('the full deck has every slide, in order', () => {
  assert.deepEqual(deckFor(fullStats()), [
    'receipt', 'headline', 'clock', 'day', 'stack', 'toolbox', 'relationship', 'saga',
    'bill', 'archetype', 'achievements', 'review', 'next-year', 'note', 'share',
  ]);
});

test('without git, the git-only slides are left out and the headline stays', () => {
  const deck = deckFor(sessionsOnlyStats());
  for (const id of ['day', 'stack']) assert.ok(!deck.includes(id), id);
  assert.ok(deck.includes('headline'));
});

test('the Rookie deck is six slides or fewer and ends with the nudge', () => {
  const deck = deckFor(rookieStats());
  assert.ok(deck.length <= 6);
  assert.equal(deck.at(-1), 'nudge');
  assert.ok(deck.includes('achievements'));
});

test('every slide names the dates its numbers cover', () => {
  const stats = fullStats();
  for (const id of deckFor(stats)) assert.match(sourceBadge(id, stats), / · .+ – /, id);
  assert.match(sourceBadge('toolbox', stats), /^sessions · /);
  assert.match(sourceBadge('day', stats), /^git · /);
  assert.match(sourceBadge('relationship', stats), /prompt history · .* \/ sessions · /);
});

test('the hero line is the argument with plenty of pushback, a contrast without it', () => {
  const argument = heroLine(fullStats());
  assert.equal(argument.kind, 'argument');
  assert.match(argument.card, /^Arguments won against Claude: 0 of \d+$/);
  assert.ok(argument.lines.includes('Arguments you won: 0'));

  const quiet = fullStats();
  quiet.relationship.corrections = 3;
  const contrastLine = heroLine(quiet);
  assert.equal(contrastLine.kind, 'contrast');
  assert.match(contrastLine.card, /^60 prompts from you\. 21 commands run by Claude\.$/);

  quiet.relationship.corrections = 10;
  assert.equal(heroLine(quiet).kind, 'argument');
  delete quiet.relationship;
  assert.equal(heroLine(quiet), null);
});

test('the plan multiple is dollars over price, per month covered', () => {
  const bill = { usd: 300, from: at(3, 1), to: at(3, 31) };
  assert.deepEqual(planMultiple(bill, 100), { multiple: 3, months: 1 });
  assert.deepEqual(planMultiple({ ...bill, to: at(5, 31) }, 100), { multiple: 1, months: 3 });
  assert.equal(planMultiple(bill, 0), null);
  assert.equal(planMultiple(bill, undefined), null);
  assert.equal(planMultiple(null, 100), null);
});

test('timeline bars sit inside the year', () => {
  const bar = timelineBar({ from: at(1, 1, 0), to: at(12, 31, 23) }, 2026);
  assert.ok(bar.left >= 0 && bar.left < 1 && bar.left + bar.width <= 100.01);
  const half = timelineBar({ from: at(7, 2, 0), to: at(7, 2, 0) }, 2026);
  assert.ok(half.width >= 1 && half.left > 49 && half.left < 51);
});

test('teasers come from real data and never reveal a result', () => {
  const stats = fullStats();
  const lines = teasers(stats, 'roast');
  assert.ok(lines.some((line) => line.includes(stats.moments.day.label)));
  assert.equal(lines.at(-1), 'Drafting your improvement plan…');
  const all = JSON.stringify(lines);
  assert.ok(!all.includes(stats.archetype.name));
  assert.deepEqual(teasers(rookieStats(), 'celebrate').slice(-1), ['Deciding whether you exceeded expectations…']);
});

test('the story card holds numbers and names of badges, nothing of the user’s own', () => {
  const stats = withHostileText(fullStats());
  stats.privateNames = ['alpha-app', 'secret-client-app'];
  const model = JSON.stringify(cardModel(stats, 'celebrate'));
  for (const secret of ['alpha-app', 'beta-api', 'gamma-site', 'secret-client-app', 'add the feature', 'src/', MALICIOUS, 'onerror']) {
    assert.ok(!model.includes(secret), `card leaks ${secret}`);
  }
  const card = cardModel(stats, 'roast');
  assert.equal(card.stamp, 'PIP: 30 DAYS TO IMPROVE');
  assert.equal(card.big.length, 3);
  assert.equal(card.header, '2026 Wrapped');
  assert.equal(card.footer, 'Get your review: /claudify-wrapped');
  assert.equal(card.badges.length <= 3, true);
});

test('the story card carries no dates at all', () => {
  const stats = fullStats();
  for (const mode of Object.keys(MODES)) {
    const text = JSON.stringify(cardModel(stats, mode));
    assert.doesNotMatch(text, /\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.? \d/, 'a date');
    assert.doesNotMatch(text, / – |\d{1,2}\/\d{1,2}|\d{4}-\d{2}/, 'a range');
  }
  assert.equal(cardModel(stats, 'celebrate').header, `${stats.year} Wrapped`);
});

test('the deck never puts data into the page as markup', () => {
  for (const name of ['app.js', 'slides.js', 'dom.js', 'lib.js']) {
    const source = webFile(name);
    for (const banned of ['innerHTML', 'outerHTML', 'insertAdjacentHTML', 'document.write', 'eval(', 'new Function', 'setAttribute(\'style\'']) {
      assert.ok(!source.includes(banned), `${name} uses ${banned}`);
    }
  }
});

test('nothing is loaded from the internet', () => {
  for (const name of ['index.html', 'styles.css', 'app.js', 'slides.js', 'dom.js', 'lib.js']) {
    assert.doesNotMatch(webFile(name), /https?:\/\/(?!127\.0\.0\.1|placeholder)/, name);
    assert.doesNotMatch(webFile(name), /@import|url\(\s*['"]?https?:/i, name);
  }
});

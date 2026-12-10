import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test, { after, before } from 'node:test';
import { deckFor, FORMATS, MODES, PALETTES, VOICE_MODES } from '../../web/lib.js';
import { clickThrough, launchBrowser, openDeck, valueAt } from '../helpers/browser.js';
import { fullStats, MALICIOUS, rookieStats, sessionsOnlyStats, withHostileText } from '../helpers/decks.js';

let browser;
before(async () => { browser = await launchBrowser(); });
after(async () => { await browser?.close(); });

const DECKS = { full: fullStats(), 'sessions-only': sessionsOnlyStats(), rookie: rookieStats() };

for (const [name, stats] of Object.entries(DECKS)) {
  test(`${name} deck: every slide shows, in order, with no errors`, async (t) => {
    const { page, problems } = await openDeck(t, browser, stats);
    assert.match(await page.locator('[data-screen=start]').innerText(), /Your file is ready/);
    assert.deepEqual(await clickThrough(page), deckFor(stats));
    assert.deepEqual(problems, []);
  });

  test(`${name} deck: every slide carries a source badge with dates`, async (t) => {
    const { page } = await openDeck(t, browser, stats);
    await clickThrough(page);
    const badges = await page.locator('section[data-slide]').evaluateAll((slides) =>
      slides.map((slide) => [slide.dataset.slide, slide.querySelector('[data-source]')?.textContent ?? '']),
    );
    assert.equal(badges.length, deckFor(stats).length);
    for (const [id, text] of badges) assert.match(text, /(git|sessions|prompt history|coverage) · .+ – .+/, id);
  });

  test(`${name} deck: numbers on screen equal stats.json`, async (t) => {
    const { page } = await openDeck(t, browser, stats);
    await clickThrough(page);
    const shown = await page.locator('[data-stat]').evaluateAll((elements) =>
      elements.map((el) => ({ path: el.dataset.stat, format: el.dataset.format, text: el.textContent })),
    );
    for (const { path: statPath, format, text } of shown) {
      assert.equal(text, FORMATS[format](valueAt(stats, statPath)), statPath);
    }
    if (name === 'full') assert.ok(shown.length >= 12, `only ${shown.length} numbers checked`);
  });
}

test('no slide shows broken text, and the heatmap has a cell for every hour of the week', async (t) => {
  const { page } = await openDeck(t, browser, DECKS.full);
  await clickThrough(page);
  const text = await page.locator('main').evaluate((el) => el.textContent);
  for (const broken of ['[object', 'undefined', 'NaN', 'null', '[Object']) assert.ok(!text.includes(broken), `the page shows "${broken}"`);
  assert.equal(await page.locator('.heatmap .cell').count(), 7 * 24);
});

test('nothing is requested from anywhere but this computer', async (t) => {
  const { page, requests, server } = await openDeck(t, browser, DECKS.full);
  await clickThrough(page);
  assert.ok(requests.length >= 6);
  for (const url of requests) assert.ok(url.startsWith(server.origin) || url.startsWith('data:'), url);
});

test('text from the user’s own data is shown as text, never run', async (t) => {
  const { page, problems } = await openDeck(t, browser, withHostileText(DECKS.full));
  await clickThrough(page);
  assert.equal(await page.evaluate(() => window.__xss), undefined, 'hostile script ran');
  assert.equal(await page.locator('img, script:not([src])').count(), 0, 'hostile element was created');
  const text = await page.locator('main').evaluate((el) => el.textContent);
  assert.ok(text.includes(MALICIOUS), 'the hostile text should appear literally');
  assert.deepEqual(problems, []);
});

for (const mode of VOICE_MODES) {
  test(`${mode}: palette and verdict stamp`, async (t) => {
    const { page, problems } = await openDeck(t, browser, DECKS.full, { mode });
    await clickThrough(page);
    assert.equal(await page.locator('body').getAttribute('data-mode'), mode);
    assert.equal(await page.locator('[data-stamp]').textContent(), MODES[mode].stamp);
    const background = await page.locator('body').evaluate((el) => getComputedStyle(el).backgroundColor);
    const hex = PALETTES[mode].bg.slice(1).match(/../g).map((part) => parseInt(part, 16));
    assert.equal(background, `rgb(${hex.join(', ')})`);
    assert.deepEqual(problems, []);
  });
}

test('keyboard arrows move through the deck', async (t) => {
  const { page } = await openDeck(t, browser, DECKS.full);
  await page.getByRole('button', { name: 'Read the full review' }).click();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  assert.equal(await page.locator('section[data-slide]:not([hidden])').getAttribute('data-slide'), deckFor(DECKS.full)[2]);
  await page.keyboard.press('ArrowLeft');
  assert.equal(await page.locator('section[data-slide]:not([hidden])').getAttribute('data-slide'), deckFor(DECKS.full)[1]);
  assert.equal(await page.getByRole('button', { name: 'Previous slide' }).isDisabled(), false);
});

test('numbers count up and end on the real value', async (t) => {
  const { page } = await openDeck(t, browser, DECKS.full, { reducedMotion: 'no-preference' });
  await page.getByRole('button', { name: 'Skip to the review' }).click();
  await page.getByRole('button', { name: 'Next slide' }).click(); // the headline
  const number = page.locator('section[data-slide=headline] [data-stat]');
  await number.and(page.locator('[data-done]')).waitFor({ timeout: 4000 });
  assert.equal(await number.textContent(), FORMATS.int(DECKS.full.totals.lines));
});

test('the opening file shows real numbers and keeps the results blacked out', async (t) => {
  const stats = DECKS.full;
  const { page, problems } = await openDeck(t, browser, stats);
  const file = page.locator('[data-screen=start]');
  await page.locator('[data-stage=ready]').waitFor();
  const valueOf = (label) => file.locator(`dd[data-field="${label}"] .odo`).getAttribute('data-value');
  assert.equal(await valueOf('Days active'), FORMATS.int(stats.totals.activeDays));
  assert.equal(await valueOf('Sessions'), FORMATS.int(stats.file.sessions));
  const ids = deckFor(stats);
  assert.match(await file.locator('dd[data-field=Codename]').innerText(), new RegExp(`slide ${ids.indexOf('archetype') + 1}$`));
  assert.match(await file.locator('dd[data-field=Assessment]').innerText(), new RegExp(`slide ${ids.indexOf('review') + 1}$`));
  const text = await file.innerText();
  assert.ok(text.includes(stats.file.firstPrompt.text), 'the first prompt is on file');
  assert.ok(!text.includes(stats.archetype.name), 'the archetype is not given away');
  const squares = await file.locator('.log').evaluate((log) => {
    const days = [...log.children].filter((cell) => !cell.classList.contains('blank'));
    return { days: days.length, lit: days.filter((cell) => cell.style.getPropertyValue('--v')).length };
  });
  assert.equal(squares.days, 365, 'one square for each day of 2026');
  assert.equal(squares.lit, Object.keys(stats.file.days).length, 'a shaded square for each active day');
  assert.deepEqual(problems, []);
});

test('the seal opens only when held: letting go early keeps it shut', async (t) => {
  const { page, problems } = await openDeck(t, browser, DECKS.full, { reducedMotion: 'no-preference' });
  const file = page.locator('[data-screen=start]');
  const seal = page.getByRole('button', { name: /Break the seal/ });
  await seal.focus();
  await page.keyboard.down(' ');
  await page.waitForTimeout(300);
  await page.keyboard.up(' ');
  assert.equal(await file.getAttribute('data-stage'), 'sealed');
  assert.match(await page.locator('.hint').innerText(), /Not quite/);
  assert.equal(await page.getByRole('button', { name: 'Read the full review' }).isVisible(), false);

  await page.keyboard.down(' ');
  await page.waitForTimeout(1600);
  await page.keyboard.up(' ');
  await page.locator('[data-stage=ready]').waitFor({ timeout: 15000 });
  await page.getByRole('button', { name: 'Read the full review' }).click();
  await page.locator('section[data-slide=receipt]:not([hidden])').waitFor({ timeout: 5000 });
  assert.deepEqual(problems, []);
});

test('holding Space breaks the seal without focusing it first', async (t) => {
  const { page, problems } = await openDeck(t, browser, DECKS.full, { reducedMotion: 'no-preference' });
  const file = page.locator('[data-screen=start]');
  assert.equal(await page.evaluate(() => document.activeElement === document.body), true, 'nothing is focused');
  await page.keyboard.down(' ');
  await page.locator('[data-stage=holding]').waitFor({ timeout: 2000 });
  await page.keyboard.up(' ');
  assert.equal(await file.getAttribute('data-stage'), 'sealed', 'letting go early keeps it shut');

  await page.keyboard.down(' ');
  await page.waitForTimeout(1600);
  await page.keyboard.up(' ');
  await page.locator('[data-stage=ready]').waitFor({ timeout: 15000 });
  assert.equal(await page.evaluate(() => scrollY), 0, 'Space did not scroll the page');
  assert.deepEqual(problems, []);
});

test('the plan price turns the bill into a multiple, and is remembered', async (t) => {
  const { page, outDir, problems } = await openDeck(t, browser, DECKS.full);
  await page.getByRole('button', { name: 'Read the full review' }).click();
  while ((await page.locator('section[data-slide]:not([hidden])').getAttribute('data-slide')) !== 'bill') {
    await page.getByRole('button', { name: 'Next slide' }).click();
  }
  await page.getByLabel(/monthly plan price/).fill('100');
  await page.getByRole('button', { name: 'Show the multiple' }).click();
  await page.locator('[data-plan-result]:not(:empty)').waitFor();
  assert.match(await page.locator('[data-plan-result]').textContent(), /^\d+(\.\d)?× your plan \(over \d+ months?\)$/);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(outDir, 'prefs.json'), 'utf8')), { planPrice: 100 });
  assert.deepEqual(problems, []);
});

test('the page itself cannot write without the token', async (t) => {
  const { page, outDir } = await openDeck(t, browser, DECKS.full);
  const status = await page.evaluate(async () =>
    (await fetch('/api/prefs', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"planPrice":5}' })).status);
  assert.equal(status, 401);
  assert.ok(!fs.existsSync(path.join(outDir, 'prefs.json')), 'nothing was saved');
});

test('reloading the tab keeps working, and the token is not left in the address', async (t) => {
  const { page, problems } = await openDeck(t, browser, DECKS.full);
  await page.getByRole('button', { name: 'Read the full review' }).waitFor();
  assert.equal(new URL(page.url()).hash, '');
  await page.reload();
  await page.getByRole('button', { name: 'Read the full review' }).waitFor();
  assert.deepEqual(await clickThrough(page), deckFor(DECKS.full));
  assert.deepEqual(problems, []);
});

test('without the token the page says so instead of showing data', async (t) => {
  const { page } = await openDeck(t, browser, DECKS.full, { url: (server) => `${server.origin}/` });
  await page.getByRole('alert').waitFor();
  assert.match(await page.getByRole('alert').textContent(), /could not load your data/);
  assert.equal(await page.locator('[data-slide]').count(), 0);
});

test('on a phone-sized screen nothing runs off the side', async (t) => {
  const { page } = await openDeck(t, browser, DECKS.full, { viewport: { width: 390, height: 844 } });
  await page.getByRole('button', { name: 'Read the full review' }).click();
  for (const id of deckFor(DECKS.full)) {
    assert.equal(await page.locator('section[data-slide]:not([hidden])').getAttribute('data-slide'), id);
    const [scroll, width] = await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth]);
    assert.ok(scroll <= width, `${id} is ${scroll}px wide on a ${width}px screen`);
    if (id !== deckFor(DECKS.full).at(-1)) await page.getByRole('button', { name: 'Next slide' }).click();
  }
});

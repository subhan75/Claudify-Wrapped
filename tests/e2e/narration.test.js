import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test, { after, before } from 'node:test';
import { buildFacts } from '../../src/narrate/facts.js';
import { getKey, setKey } from '../../web/narration.js';
import { deckFor } from '../../web/lib.js';
import { launchBrowser, openDeck } from '../helpers/browser.js';
import { fullStats, MALICIOUS } from '../helpers/decks.js';
import { fullDraft } from '../helpers/narration.js';

let browser;
before(async () => { browser = await launchBrowser(); });
after(async () => { await browser?.close(); });

const stats = fullStats();
const facts = buildFacts(stats);

/** Opens the deck with facts on disk, and a way to "write" narration while the page is open. */
async function open(t, options) {
  const opened = await openDeck(t, browser, stats, options);
  fs.mkdirSync(opened.outDir, { recursive: true });
  fs.writeFileSync(path.join(opened.outDir, 'facts.json'), JSON.stringify(facts));
  const write = (replacements, partial) => {
    const draft = fullDraft(facts, replacements);
    let body = draft;
    if (partial) {
      body = {};
      for (const key of partial) setKey(body, key, getKey(draft, key));
    }
    fs.writeFileSync(path.join(opened.outDir, 'narration.json'), JSON.stringify({ version: 1, ...body }));
  };
  return { ...opened, write };
}

const goTo = async (page, id) => {
  while ((await page.locator('section[data-slide]:not([hidden])').getAttribute('data-slide')) !== id) {
    await page.getByRole('button', { name: 'Next slide' }).click();
  }
};

test('slides fill in by themselves while the person is tapping, without a reload', async (t) => {
  const { page, write, problems } = await open(t);
  await page.getByRole('button', { name: 'Read the full review' }).click();
  await page.evaluate(() => { window.__marker = 'same page'; });

  // Before anything is written: placeholders, and the deck still works.
  await goTo(page, 'day');
  assert.equal(await page.locator('[data-for=day]').getAttribute('data-narration'), 'pending');
  assert.match(await page.locator('[data-for=day]').textContent(), /still writing/);
  assert.equal(await page.getByRole('button', { name: 'Next slide' }).isEnabled(), true);

  // Claude writes a first part, then the rest.
  write({ 'celebrate.day': 'Mar 4 was a very big day, and it was all yours to enjoy, 3 commits at a time.' }, ['celebrate.day']);
  await page.locator('[data-for=day][data-narration=ready]').waitFor({ state: 'attached', timeout: 8000 });
  assert.match(await page.locator('[data-for=day]').textContent(), /very big day/);
  assert.equal(await page.locator('[data-for=review]').getAttribute('data-narration'), 'pending', 'the review was not written yet');

  write({});
  await page.locator('[data-for=saga][data-narration=ready]').waitFor({ state: 'attached', timeout: 8000 });
  assert.equal(await page.evaluate(() => window.__marker), 'same page');
  assert.deepEqual(problems, []);
});

test('every narrated slide shows its text once written, in the chosen voice', async (t) => {
  const { page, write } = await open(t, { mode: 'roast' });
  write({
    'roast.day': 'The roast voice says this one, about the day, with a wink.',
    'roast.review': { rating: 'Needs improvement', strengths: ['First strength, written for roast.', 'Second strength, written for roast.', 'Third strength, written for roast.'], growth: 'Growth: written for roast too.' },
    'celebrate.day': 'The celebrate voice must never appear in the roast deck at all.',
  });
  await page.getByRole('button', { name: 'Read the full review' }).click();
  await goTo(page, 'review');
  await page.locator('[data-for=review][data-narration=ready]').waitFor({ state: 'attached', timeout: 8000 });
  assert.equal(await page.locator('[data-for=review] .rating').textContent(), 'Needs improvement');
  assert.equal(await page.locator('[data-for=review] li').count(), 3);
  assert.match(await page.locator('[data-for=review]').textContent(), /Growth: written for roast too/);
  const text = await page.locator('main').evaluate((el) => el.textContent);
  assert.ok(text.includes('The roast voice says this one'));
  assert.ok(!text.includes('celebrate voice must never appear'));
  await goTo(page, 'next-year');
  assert.equal(await page.locator('[data-for=next-year] li').count(), 3);
});

test('the note is the same in every mode, and only the spicy one has the postscript', async (t) => {
  for (const [mode, expectsPostscript] of [['celebrate', false], ['spicy', true]]) {
    const { page, write } = await open(t, { mode });
    write({ 'spicy.postscript': 'P.S. I would still pair with you, quietly, and never tell anyone.' });
    await page.getByRole('button', { name: 'Read the full review' }).click();
    await goTo(page, 'note');
    await page.locator('[data-for=note][data-narration=ready]').waitFor({ state: 'attached', timeout: 8000 });
    const text = await page.locator('[data-for=note]').textContent();
    assert.match(text, /Thank you for this year/, mode);
    assert.equal(text.includes('P.S. I would still pair'), expectsPostscript, mode);
  }
});

test('whatever Claude writes is shown as text and never run', async (t) => {
  const { page, write, problems } = await open(t);
  write({ 'celebrate.day': MALICIOUS, 'celebrate.saga': MALICIOUS, 'celebrate.review': { rating: MALICIOUS, strengths: [MALICIOUS, MALICIOUS, MALICIOUS], growth: MALICIOUS } });
  await page.getByRole('button', { name: 'Read the full review' }).click();
  await goTo(page, 'day');
  await page.locator('[data-for=day][data-narration=ready]').waitFor({ state: 'attached', timeout: 8000 });
  await goTo(page, 'review');
  await page.locator('[data-for=review][data-narration=ready]').waitFor({ state: 'attached', timeout: 8000 });
  assert.equal(await page.evaluate(() => window.__xss), undefined, 'hostile script ran');
  assert.equal(await page.locator('img, script:not([src])').count(), 0);
  assert.ok((await page.locator('[data-for=day]').textContent()).includes('<img src=x'));
  assert.deepEqual(problems, []);
});

test('the story card uses Claude’s own hero line once it exists', async (t) => {
  const { page, write } = await open(t);
  write({ 'celebrate.hero': 'Claude says: you were right about everything.' });
  await page.getByRole('button', { name: 'Read the full review' }).click();
  await goTo(page, 'share');
  await page.waitForFunction(() => JSON.parse(document.querySelector('[data-preview]')?.dataset.report ?? '{"texts":[]}').texts.join(' ').includes('you were right about everything'), null, { timeout: 8000 });
  assert.ok(!(await page.locator('main').evaluate((el) => el.textContent)).includes('strict'));
});

test('the page stops asking once everything has arrived', async (t) => {
  const { page, write } = await open(t);
  const asked = [];
  page.on('request', (request) => request.url().endsWith('/api/narration') && asked.push(Date.now()));
  await page.getByRole('button', { name: 'Read the full review' }).click();
  write({});
  await page.waitForResponse((r) => r.url().endsWith('/api/narration') && r.status() === 200, { timeout: 8000 });
  await page.locator('[data-for=day][data-narration=ready]').waitFor({ state: 'attached', timeout: 8000 });
  const count = asked.length;
  await page.waitForTimeout(5000);
  assert.equal(asked.length, count, 'still polling after the narration was complete');
});

test('the deck is complete before any narration: every slide can be reached', async (t) => {
  const { page, problems } = await open(t);
  await page.getByRole('button', { name: 'Read the full review' }).click();
  for (const id of deckFor(stats)) {
    assert.equal(await page.locator('section[data-slide]:not([hidden])').getAttribute('data-slide'), id);
    if (id !== 'share') await page.getByRole('button', { name: 'Next slide' }).click();
  }
  assert.deepEqual(problems, []);
});

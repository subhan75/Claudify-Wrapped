import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test, { after, before } from 'node:test';
import { buildFacts, buildGuard } from '../../src/narrate/facts.js';
import { gramHashes } from '../../src/narrate/checker.js';
import { deckFor, MODES } from '../../web/lib.js';
import { findPrivateNames } from '../../web/safety.js';
import { launchBrowser, openDeck } from '../helpers/browser.js';
import { fullStats } from '../helpers/decks.js';
import { fullDraft } from '../helpers/narration.js';
import { pngSize } from '../helpers/png.js';

let browser;
before(async () => { browser = await launchBrowser(); });
after(async () => { await browser?.close(); });

const stats = fullStats();
const facts = buildFacts(stats);
const PROMPTS = [{ text: 'add the feature right now please' }, { text: 'no, that is wrong again' }, { text: 'please, thanks a lot' }];
const guard = buildGuard(stats, facts, PROMPTS);
const draft = fullDraft(facts);
const STRICT = draft.strict.roast;

/** A dare in progress. The dice are fixed to Roast, and the dice rolls are counted. */
async function openDare(t, { mode = 'dare', reducedMotion = 'reduce', strictPost } = {}) {
  const rolls = [];
  const opened = await openDeck(t, browser, stats, { mode, reducedMotion, serverOptions: { roll: (n) => { rolls.push(n); return 1; } } });
  fs.mkdirSync(opened.outDir, { recursive: true });
  const narration = structuredClone(draft);
  if (strictPost) narration.strict.roast.post = strictPost;
  fs.writeFileSync(path.join(opened.outDir, 'facts.json'), JSON.stringify(facts));
  fs.writeFileSync(path.join(opened.outDir, 'guard.json'), JSON.stringify(guard));
  fs.writeFileSync(path.join(opened.outDir, 'narration.json'), JSON.stringify({ version: 1, ...narration }));
  return { ...opened, rolls, files: { card: path.join(opened.outDir, 'cards', 'claudify-wrapped-2026-dare.png'), post: path.join(opened.outDir, 'posts', 'claudify-wrapped-2026-dare.txt') } };
}

const clipboard = async (page) => (await page.evaluate(() => navigator.clipboard.readText())).replaceAll('\r\n', '\n');
const pageText = (page) => page.locator('main').evaluate((el) => el.textContent);

/** How much fine detail a picture has (edges, not slopes): near zero for a blur, large for sharp text. */
async function detail(page, locator) {
  const png = await locator.screenshot();
  return page.evaluate(async (base64) => {
    const image = new Image();
    image.src = `data:image/png;base64,${base64}`;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    const c = canvas.getContext('2d');
    c.drawImage(image, 0, 0);
    const { data } = c.getImageData(0, 0, image.width, image.height);
    const grey = (x, y) => data[(y * image.width + x) * 4] + data[(y * image.width + x) * 4 + 1] + data[(y * image.width + x) * 4 + 2];
    let total = 0;
    for (let y = 1; y < image.height - 1; y += 1) {
      for (let x = 1; x < image.width - 1; x += 1) {
        total += Math.abs(4 * grey(x, y) - grey(x - 1, y) - grey(x + 1, y) - grey(x, y - 1) - grey(x, y + 1));
      }
    }
    return total / (image.width * image.height);
  }, png.toString('base64'));
}

test('first the dare must be accepted: only exactly I DARE continues, and nothing of the review is on the page', async (t) => {
  const { page, problems } = await openDare(t);
  await page.locator('[data-dare=intro]').waitFor();
  assert.equal(await page.locator('.slide, [data-screen=deck], [data-screen=start], canvas').count(), 0, 'no slides and no cards yet');
  const text = await pageText(page);
  for (const hidden of [STRICT.hero, STRICT.post.slice(0, 30), stats.archetype.name, 'OPENED IN PUBLIC']) assert.ok(!text.includes(hidden), `the page already shows "${hidden}"`);

  const go = page.getByRole('button', { name: 'Roll the dice' });
  const field = page.getByLabel('Type I DARE to continue');
  assert.equal(await go.isDisabled(), true);
  for (const wrong of ['i dare', 'I dare', 'I DARE ', ' I DARE', 'I  DARE', 'DARE', 'I DARE!']) {
    await field.fill(wrong);
    assert.equal(await go.isDisabled(), true, `"${wrong}" must not work`);
  }
  await field.fill('I DARE');
  assert.equal(await go.isEnabled(), true);
  assert.deepEqual(problems, []);
});

test('the dice are rolled in front of you, you do not choose, and the voice sets the colours', async (t) => {
  const { page, rolls } = await openDare(t, { reducedMotion: 'no-preference' });
  assert.equal(await page.locator('body').evaluate((el) => getComputedStyle(el).backgroundColor), 'rgb(216, 184, 137)', 'kraft paper first');
  await page.getByLabel('Type I DARE to continue').fill('I DARE');
  await page.getByRole('button', { name: 'Roll the dice' }).click();
  await page.locator('[data-dice]').waitFor();
  const faces = new Set();
  const watch = setInterval(() => page.locator('[data-dice]').textContent({ timeout: 100 }).then((x) => faces.add(x)).catch(() => {}), 60);
  await page.locator('[data-dice][data-voice=roast]').waitFor({ timeout: 8000 });
  clearInterval(watch);
  assert.equal(await page.locator('[data-dice]').textContent(), '🎲 Roast');
  assert.ok(faces.size >= 2, `the dice never seemed to roll: ${[...faces]}`);
  await page.locator('[data-dare=sealed]').waitFor({ timeout: 8000 });
  assert.equal(await page.locator('body').getAttribute('data-mode'), 'roast');
  assert.deepEqual(rolls, [3]);
});

test('the sealed card cannot be read: it is a tiny blur, and none of its words are on the page', async (t) => {
  const { page, problems } = await openDare(t);
  await page.getByLabel('Type I DARE to continue').fill('I DARE');
  await page.getByRole('button', { name: 'Roll the dice' }).click();
  await page.getByRole('button', { name: 'Post it' }).waitFor();
  await page.waitForFunction(() => !document.querySelector('button.primary')?.disabled);

  const sealed = page.locator('[data-sealed]');
  assert.deepEqual(await sealed.evaluate((c) => [c.width, c.height]), [14, 25], 'far too few pixels to read');
  assert.equal(await page.locator('[data-report]').count(), 0, 'no record of what is on the card');
  assert.equal(await page.locator('.slide, [data-screen=deck]').count(), 0, 'no slides');
  const text = await pageText(page);
  for (const hidden of [STRICT.hero, STRICT.post.slice(0, 30), stats.archetype.name, stats.archetype.name.toUpperCase(), 'OPENED IN PUBLIC', 'Posted on a dare', '50,211', MODES.roast.stamp]) {
    assert.ok(!text.includes(hidden), `the sealed page shows "${hidden}"`);
  }
  assert.equal(await page.getByRole('button', { name: 'I posted it' }).isHidden(), true, 'cannot say "I posted it" yet');
  assert.deepEqual(problems, []);
});

test('a refresh cannot skip a step or re-roll', async (t) => {
  const { page, rolls } = await openDare(t);
  await page.getByLabel('Type I DARE to continue').fill('I DARE');
  await page.getByRole('button', { name: 'Roll the dice' }).click();
  await page.locator('[data-dare=sealed]').waitFor();
  await page.reload();
  await page.locator('[data-dare=sealed]').waitFor();
  assert.equal(await page.locator('body').getAttribute('data-mode'), 'roast');
  assert.deepEqual(rolls, [3], 'rolled exactly once');
  assert.equal(await page.getByRole('button', { name: 'I posted it' }).isHidden(), true);
  // The server refuses too, whatever the page does.
  const early = await page.evaluate(async () => (await fetch('/api/dare/opened', { method: 'POST', headers: { 'x-claudify-token': sessionStorage.getItem('claudify-token'), 'content-type': 'application/json' }, body: '{}' })).status);
  assert.equal(early, 403);
});

test('"Post it", then "I posted it": the card unseals and the bonus review appears, and nothing leaked', async (t) => {
  const { page, files, revealed, context, outDir, problems } = await openDare(t);
  await page.getByLabel('Type I DARE to continue').fill('I DARE');
  await page.getByRole('button', { name: 'Roll the dice' }).click();
  await page.waitForFunction(() => !document.querySelector('[data-dare=sealed] button.primary')?.disabled);
  const sealedDetail = await detail(page, page.locator('[data-sealed]'));

  const popup = context.waitForEvent('page');
  await page.getByRole('button', { name: 'Post it' }).click();
  const composer = await popup;
  await composer.waitForURL('https://www.linkedin.com/feed/?shareActive=true', { timeout: 10_000 });
  await page.locator('[data-status]', { hasText: 'Card saved at' }).waitFor();

  assert.deepEqual(pngSize(fs.readFileSync(files.card)), [1080, 1920]);
  assert.equal(fs.readFileSync(files.post, 'utf8'), `${STRICT.post}\n`);
  assert.equal(await clipboard(page), STRICT.post);
  assert.deepEqual(revealed, [files.card]);
  assert.equal(await page.getByRole('button', { name: 'I posted it' }).isVisible(), true);
  assert.ok(!(await pageText(page)).includes(STRICT.post.slice(0, 30)), 'the post is not shown on the page, even after posting');
  assert.equal(await page.locator('[data-report]').count(), 0, 'still sealed');

  // What was posted has no prompt wording and no project names.
  const posted = await clipboard(page);
  assert.deepEqual(findPrivateNames(posted, stats.privateNames), []);
  const grams = gramHashes(posted);
  assert.ok(guard.promptGrams.every((hash) => !grams.has(hash)), 'the post copies a prompt');

  await page.getByRole('button', { name: 'I posted it' }).click();
  await page.locator('[data-dare=open]').waitFor();
  const card = page.locator('[data-dare=open] canvas');
  const report = JSON.parse(await card.getAttribute('data-report'));
  const texts = report.texts.join(' ');
  for (const wanted of [STRICT.hero.split(' ')[0], 'OPENED IN PUBLIC', 'Posted on a dare', "I haven't seen this yet", 'Get your review: /claudify-wrapped']) {
    assert.ok(texts.includes(wanted), `the unsealed card is missing "${wanted}"`);
  }
  assert.deepEqual(findPrivateNames(texts, stats.privateNames), [], 'a project name is on the card');
  const cardGrams = gramHashes(texts);
  assert.ok(guard.promptGrams.every((hash) => !cardGrams.has(hash)), 'the card copies a prompt');
  const openDetail = await detail(page, card);
  // The sealed picture also has a coloured border, which counts as edges; 2x is a sanity check, not the proof (the proof is 14 x 25 pixels).
  assert.ok(openDetail > sealedDetail * 2, `the unsealed card (${openDetail.toFixed(1)}) should be sharper than the blur (${sealedDetail.toFixed(1)})`);

  // The bonus slide shows the review that was withheld, in the rolled voice.
  const bonus = await page.locator('[data-bonus]').textContent();
  assert.ok(bonus.includes(draft.roast.review.rating) && bonus.includes(draft.roast.review.growth));
  assert.equal(await page.locator('.stamp').textContent(), MODES.roast.stamp);

  await page.getByRole('button', { name: 'Open the whole deck' }).click();
  await page.locator('section[data-slide]').first().waitFor({ state: 'attached' });
  assert.equal(await page.locator('section[data-slide]').count(), deckFor(stats).length);
  assert.equal(await page.locator('body').getAttribute('data-mode'), 'roast');
  assert.ok(fs.existsSync(path.join(outDir, 'cards')));
  assert.deepEqual(problems, []);
});

test('the posted file is exactly the card that is shown afterwards', async (t) => {
  const { page, files } = await openDare(t);
  await page.getByLabel('Type I DARE to continue').fill('I DARE');
  await page.getByRole('button', { name: 'Roll the dice' }).click();
  await page.waitForFunction(() => !document.querySelector('[data-dare=sealed] button.primary')?.disabled);
  await page.getByRole('button', { name: 'Post it' }).click();
  await page.locator('[data-status]', { hasText: 'Card saved at' }).waitFor();
  await page.getByRole('button', { name: 'I posted it' }).click();
  await page.locator('[data-dare=open] canvas').waitFor();
  const same = await page.evaluate(async (base64) => {
    const image = new Image();
    image.src = `data:image/png;base64,${base64}`;
    await image.decode();
    const saved = document.createElement('canvas');
    saved.width = 1080;
    saved.height = 1920;
    saved.getContext('2d').drawImage(image, 0, 0);
    const shown = document.querySelector('[data-dare=open] canvas');
    const a = saved.getContext('2d').getImageData(0, 0, 1080, 1920).data;
    const b = shown.getContext('2d').getImageData(0, 0, 1080, 1920).data;
    let different = 0;
    for (let i = 0; i < a.length; i += 1) if (a[i] !== b[i]) different += 1;
    return different;
  }, fs.readFileSync(files.card).toString('base64'));
  assert.equal(same, 0);
});

test('a post that names a project is never handed over: nothing is copied, saved or opened', async (t) => {
  const bad = `Claude reviewed my year and named alpha-app straight away. ${'More words follow here. '.repeat(14)}What is your archetype?`;
  const { page, files, context } = await openDare(t, { strictPost: bad });
  await page.getByLabel('Type I DARE to continue').fill('I DARE');
  await page.getByRole('button', { name: 'Roll the dice' }).click();
  await page.waitForFunction(() => !document.querySelector('[data-dare=sealed] button.primary')?.disabled);
  let opened = false;
  context.on('page', () => { opened = true; });
  await page.getByRole('button', { name: 'Post it' }).click();
  await page.locator('[data-status]', { hasText: 'Nothing was posted' }).waitFor();
  assert.ok(!fs.existsSync(files.post), 'no post file');
  assert.equal(await page.getByRole('button', { name: 'I posted it' }).isHidden(), true, 'cannot reveal after a failed post');
  assert.equal(await page.getByRole('button', { name: 'Post it' }).isEnabled(), true, 'can try again');
  assert.ok(opened, 'the empty tab opened by the click is closed again');
  await page.waitForTimeout(300);
  assert.equal(context.pages().length, 1, 'no stray tab is left open');
});

test('allowing a project name on the share screen does not weaken a dare', async (t) => {
  // An ordinary session: the person allows "alpha-app" and shares a post that names it.
  const opened = await openDeck(t, browser, stats, { mode: 'celebrate', serverOptions: { roll: () => 1 } });
  fs.mkdirSync(opened.outDir, { recursive: true });
  const narration = structuredClone(draft);
  narration.celebrate.post = 'A post about alpha-app, the project that ate my year, and nothing else at all.';
  fs.writeFileSync(path.join(opened.outDir, 'facts.json'), JSON.stringify(facts));
  fs.writeFileSync(path.join(opened.outDir, 'guard.json'), JSON.stringify(guard));
  fs.writeFileSync(path.join(opened.outDir, 'narration.json'), JSON.stringify({ version: 1, ...narration }));
  const { page } = opened;
  await page.getByRole('button', { name: 'Read the full review' }).click();
  while ((await page.locator('section[data-slide]:not([hidden])').getAttribute('data-slide')) !== 'share') await page.getByRole('button', { name: 'Next slide' }).click();
  await page.locator('details.unhide summary').click();
  await page.getByLabel('Allow “alpha-app” in my card and post').check();
  await page.getByLabel('I checked the card and the post.').check();
  await page.getByRole('button', { name: 'Copy post' }).click();
  await page.locator('[data-status]', { hasText: 'Copied your post' }).waitFor();
  assert.ok((await clipboard(page)).includes('alpha-app'), 'the allowed name is in the ordinary post');

  // The same server, now asked for a dare: its post is the prompt-free one and has no project name.
  const call = (pathname, body, headers = {}) => page.evaluate(async ({ pathname, body, headers }) => {
    const response = await fetch(pathname, { method: 'POST', headers: { 'x-claudify-token': sessionStorage.getItem('claudify-token'), 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
    return { status: response.status, body: await response.json() };
  }, { pathname, body, headers });
  assert.equal((await call('/api/dare/start', { phrase: 'I DARE' })).status, 200);
  const posted = await call('/api/export/post', { mode: 'dare', allow: ['alpha-app'] }, { 'x-claudify-dare': 'yes' });
  assert.equal(posted.status, 200);
  assert.ok(!posted.body.text.includes('alpha-app'));
  assert.equal(posted.body.text, STRICT.post);
});

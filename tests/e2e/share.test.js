import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test, { after, before } from 'node:test';
import { ARCHETYPES } from '../../src/stats/archetypes.js';
import { buildFacts } from '../../src/narrate/facts.js';
import { MODES, PALETTES, VOICE_MODES } from '../../web/lib.js';
import { launchBrowser, openDeck } from '../helpers/browser.js';
import { FOURTH_BADGE, fullStats, THREE_BADGES } from '../helpers/decks.js';
import { fullDraft } from '../helpers/narration.js';
import { pngSize } from '../helpers/png.js';

let browser;
before(async () => { browser = await launchBrowser(); });
after(async () => { await browser?.close(); });

const stats = fullStats();
stats.achievements.unlocked = [...THREE_BADGES, FOURTH_BADGE];
const facts = buildFacts(stats);

const PLANTED = ['dev@example.com', 'https://example.com/leak', 'C:\\Users\\dev\\app', 'sk-ant-api03-AbCdEfGhIjKlMnOpQrStUv', 'alpha-app', 'src/secret.js'];

/** Opens the share screen. Narration can be written while it is open. */
async function open(t, { narration = true, replacements = {}, useStats = stats, ...options } = {}) {
  const opened = await openDeck(t, browser, useStats, options);
  fs.mkdirSync(opened.outDir, { recursive: true });
  fs.writeFileSync(path.join(opened.outDir, 'facts.json'), JSON.stringify(facts));
  const write = (more = replacements) => fs.writeFileSync(path.join(opened.outDir, 'narration.json'), JSON.stringify({ version: 1, ...fullDraft(facts, more) }));
  if (narration) write();
  const { page } = opened;
  await page.getByRole('button', { name: 'Read the full review' }).click();
  while ((await page.locator('section[data-slide]:not([hidden])').getAttribute('data-slide')) !== 'share') {
    await page.getByRole('button', { name: 'Next slide' }).click();
  }
  await page.locator('[data-preview]').waitFor();
  return { ...opened, write };
}

const report = async (page) => JSON.parse(await page.locator('[data-preview]').getAttribute('data-report'));
const confirm = (page) => page.getByLabel('I checked the card and the post.').check();
const cardFile = (outDir, mode) => path.join(outDir, 'cards', `claudify-wrapped-2026-${mode}.png`);
const postFile = (outDir, mode) => path.join(outDir, 'posts', `claudify-wrapped-2026-${mode}.txt`);
// Windows turns "\n" into "\r\n" on the clipboard.
const readClipboard = async (page) => (await page.evaluate(() => navigator.clipboard.readText())).replaceAll('\r\n', '\n');

/** Do the saved PNG and the card the page would draw from the same fields look identical? */
async function pixelsMatch(page, savedPng, edits, mode) {
  return page.evaluate(async ({ base64, edits, mode, stats, narration }) => {
    const { renderCard } = await import('/card-canvas.js');
    const { finalCard, blockedNames } = await import('/share-model.js');
    const { PALETTES } = await import('/lib.js');
    const image = new Image();
    image.src = `data:image/png;base64,${base64}`;
    await image.decode();
    const saved = document.createElement('canvas');
    saved.width = image.width;
    saved.height = image.height;
    saved.getContext('2d').drawImage(image, 0, 0);
    const expected = document.createElement('canvas');
    const { model } = finalCard(stats, mode, narration, edits, blockedNames(stats, new Set()));
    renderCard(expected, model, PALETTES[mode]);
    const a = saved.getContext('2d').getImageData(0, 0, 1080, 1920).data;
    const b = expected.getContext('2d').getImageData(0, 0, 1080, 1920).data;
    let different = 0;
    for (let i = 0; i < a.length; i += 1) if (a[i] !== b[i]) different += 1;
    return { size: [image.width, image.height], different };
  }, { base64: savedPng.toString('base64'), edits, mode, stats, narration: fullDraft(facts) });
}

test('three cards are previewed at a quarter size, and the chosen one is larger', async (t) => {
  const { page, problems } = await open(t);
  assert.deepEqual(await page.locator('[data-preview]').evaluate((el) => [el.width, el.height]), [1080, 1920], 'drawn at full size');
  for (const mode of VOICE_MODES) {
    const box = await page.locator(`[data-thumb=${mode}]`).boundingBox();
    assert.deepEqual([Math.round(box.width), Math.round(box.height)], [270, 480], mode);
  }
  const big = await page.locator('[data-preview]').boundingBox();
  assert.deepEqual([Math.round(big.width), Math.round(big.height)], [432, 768]);
  assert.equal(await page.getByRole('button', { name: 'Dare' }).count(), 0, 'Dare is not built yet');
  assert.deepEqual(problems, []);
});

test('nothing can be saved, copied or posted until the person has checked it', async (t) => {
  const { page, outDir } = await open(t);
  const buttons = ['Save card', 'Copy post', 'Post to LinkedIn'];
  for (const name of buttons) assert.equal(await page.getByRole('button', { name }).isDisabled(), true, `${name} starts disabled`);
  assert.match(await page.locator('[data-warning]').textContent(), /These may quote your prompts\. Check every card for client names, secrets or anything private\./);

  await confirm(page);
  for (const name of buttons) assert.equal(await page.getByRole('button', { name }).isEnabled(), true, `${name} after checking`);

  // Any edit asks for a new check.
  await page.getByLabel('Main line on the card').fill('A new line, edited just now.');
  for (const name of buttons) assert.equal(await page.getByRole('button', { name }).isDisabled(), true, `${name} after an edit`);
  assert.equal(await page.getByLabel('I checked the card and the post.').isChecked(), false);

  // The server says no as well, whatever the page does.
  const status = await page.evaluate(async () => {
    const token = sessionStorage.getItem('claudify-token');
    const card = await (await fetch('/api/export/card?mode=celebrate', { method: 'POST', headers: { 'x-claudify-token': token, 'content-type': 'image/png' }, body: new Blob(['x']) })).status;
    const post = await (await fetch('/api/export/post', { method: 'POST', headers: { 'x-claudify-token': token, 'content-type': 'application/json' }, body: JSON.stringify({ mode: 'celebrate', text: 'hi there', confirmed: false }) })).status;
    return [card, post];
  });
  assert.deepEqual(status, [403, 403]);
  assert.ok(!fs.existsSync(cardFile(outDir, 'celebrate')) && !fs.existsSync(postFile(outDir, 'celebrate')));
});

test('the saved card is exactly 1080 × 1920 and is what the preview showed', async (t) => {
  const { page, outDir, problems } = await open(t);
  await confirm(page);
  await page.getByRole('button', { name: 'Save card' }).click();
  await page.locator('[data-status]', { hasText: 'Saved the card to' }).waitFor();
  const bytes = fs.readFileSync(cardFile(outDir, 'celebrate'));
  assert.deepEqual(pngSize(bytes), [1080, 1920]);
  const { size, different } = await pixelsMatch(page, bytes, {}, 'celebrate');
  assert.deepEqual(size, [1080, 1920]);
  assert.equal(different, 0, 'the saved card differs from the preview');
  assert.deepEqual(problems, []);
});

test('edited text appears in the saved card and in the copied post', async (t) => {
  const { page, outDir } = await open(t);
  const hero = 'Edited hero line for the card, by hand.';
  const post = 'My own post, edited by hand.\n\nSecond paragraph stays.';
  await page.getByLabel('Main line on the card').fill(hero);
  await page.getByLabel('The post to share with your card').fill(post);
  await confirm(page);

  await page.getByRole('button', { name: 'Save card' }).click();
  await page.locator('[data-status]', { hasText: 'Saved the card to' }).waitFor();
  const saved = fs.readFileSync(cardFile(outDir, 'celebrate'));
  assert.equal((await pixelsMatch(page, saved, { hero }, 'celebrate')).different, 0, 'the edit is in the PNG');
  assert.ok((await pixelsMatch(page, saved, {}, 'celebrate')).different > 1000, 'and the unedited card is different');
  assert.ok((await report(page)).texts.join(' ').includes('Edited hero line for the card'));

  await page.getByRole('button', { name: 'Copy post' }).click();
  await page.locator('[data-status]', { hasText: 'Copied your post' }).waitFor();
  assert.equal(await readClipboard(page), post);
  assert.equal(fs.readFileSync(postFile(outDir, 'celebrate'), 'utf8'), `${post}\n`);
});

test('keys, emails, links, paths and repository names never reach the card, the clipboard or the files', async (t) => {
  // They are planted in Claude's own lines (as if the checker had missed them) and typed by hand.
  const planted = PLANTED.join(' and ');
  const { page, outDir } = await open(t, {
    replacements: {
      'celebrate.hero': `Hero with ${PLANTED[0]} and ${PLANTED[4]}`,
      'celebrate.post': `A post with ${planted}, then more normal words after it.`,
    },
  });
  await page.getByLabel('Line under your archetype').fill(`hint ${PLANTED[1]}`);
  await confirm(page);

  const notice = await page.locator('[data-removed]').textContent();
  assert.match(notice, /^Taken out before sharing: /);
  for (const kind of ['email address', 'link', 'key or password', 'private name', 'file path']) assert.ok(notice.includes(kind), `the notice does not mention ${kind}: ${notice}`);
  const drawn = (await report(page)).texts.join('\n');
  for (const secret of PLANTED) assert.ok(!drawn.includes(secret), `the card shows ${secret}`);

  await page.getByRole('button', { name: 'Save card' }).click();
  // One message at a time: wait for the save, or its message can replace the copy's.
  await page.locator('[data-status]', { hasText: 'Saved the card to' }).waitFor();
  await page.getByRole('button', { name: 'Copy post' }).click();
  await page.locator('[data-status]', { hasText: 'Copied your post' }).waitFor();
  const clipboard = await readClipboard(page);
  const file = fs.readFileSync(postFile(outDir, 'celebrate'), 'utf8');
  for (const secret of PLANTED) {
    assert.ok(!clipboard.includes(secret), `the clipboard has ${secret}`);
    assert.ok(!file.includes(secret), `the post file has ${secret}`);
  }
  assert.match(clipboard, /then more normal words after it/);
  assert.ok(clipboard.includes('a project'));
  // The scrubbed card is what was saved.
  const saved = fs.readFileSync(cardFile(outDir, 'celebrate'));
  assert.equal(saved.includes(Buffer.from('alpha-app')), false);
});

test('the list of blocked names starts closed, has no duplicates and no ordinary words', async (t) => {
  const crowded = structuredClone(stats);
  crowded.privateNames = ['Paper-Boat', 'Paper_Boat', 'paper boat', 'alpha-app', 'pages', 'services', 'src', 'frontend'];
  const { page } = await open(t, { useStats: crowded });
  assert.equal(await page.locator('details.unhide').getAttribute('open'), null, 'closed until opened');
  assert.match(await page.locator('details.unhide summary').textContent(), /Names kept out of everything you share \(2\)/);
  await page.locator('details.unhide summary').click();
  assert.deepEqual(await page.locator('details.unhide label').allTextContents(), [' Allow “Paper-Boat” in my card and post', ' Allow “alpha-app” in my card and post']);
});

test('allowing a name allows every way it is spelled', async (t) => {
  const crowded = structuredClone(stats);
  crowded.privateNames = ['Paper-Boat', 'Paper_Boat', 'alpha-app'];
  const { page } = await open(t, { useStats: crowded, replacements: { 'celebrate.post': 'Paper-Boat and Paper_Boat and alpha-app were all in the post today.' } });
  await page.locator('details.unhide summary').click();
  await page.getByLabel('Allow “Paper-Boat” in my card and post').check();
  await confirm(page);
  await page.getByRole('button', { name: 'Copy post' }).click();
  await page.locator('[data-status]', { hasText: 'Copied your post' }).waitFor();
  assert.equal(await readClipboard(page), 'Paper-Boat and Paper_Boat and a project were all in the post today.');
});

test('a repository name can be allowed back in, one at a time', async (t) => {
  const { page, outDir } = await open(t, { replacements: { 'celebrate.post': 'A post about alpha-app and secret-client-app, and nothing else.' } });
  await page.locator('details.unhide summary').click();
  await page.getByLabel('Allow “alpha-app” in my card and post').check();
  await confirm(page);
  await page.getByRole('button', { name: 'Copy post' }).click();
  await page.locator('[data-status]', { hasText: 'Copied your post' }).waitFor();
  assert.equal(await readClipboard(page), 'A post about alpha-app and a project, and nothing else.');
  assert.equal(fs.readFileSync(postFile(outDir, 'celebrate'), 'utf8'), 'A post about alpha-app and a project, and nothing else.\n');
});

test('switching voice changes the card, the colours and the post, and keeps each voice’s edits', async (t) => {
  const { page } = await open(t);
  await page.getByLabel('Main line on the card').fill('Celebrate edit that must survive.');
  await confirm(page);

  await page.getByRole('button', { name: 'Roast', exact: true }).click();
  assert.equal(await page.locator('body').getAttribute('data-mode'), 'roast');
  assert.equal(await page.locator('[data-preview]').getAttribute('aria-label'), 'Roast story card preview');
  assert.equal(await page.getByLabel('I checked the card and the post.').isChecked(), false, 'a different card needs a new check');
  assert.equal(await page.getByLabel('Main line on the card').inputValue(), fullDraft(facts).roast.hero);
  assert.match(await page.getByLabel('The post to share with your card').inputValue(), /performance improvement plan/);
  assert.ok((await report(page)).texts.join(' ').includes(MODES.roast.stamp.split(' ')[0]));
  const colour = await page.locator('body').evaluate((el) => getComputedStyle(el).backgroundColor);
  const [r, g, b] = PALETTES.roast.bg.slice(1).match(/../g).map((x) => parseInt(x, 16));
  assert.equal(colour, `rgb(${r}, ${g}, ${b})`);

  await page.getByRole('button', { name: 'Celebrate', exact: true }).click();
  assert.equal(await page.getByLabel('Main line on the card').inputValue(), 'Celebrate edit that must survive.');
});

test('every field stays readable in every voice', async (t) => {
  const { page } = await open(t);
  for (const mode of VOICE_MODES) {
    await page.getByRole('button', { name: MODES[mode].label, exact: true }).click();
    const fields = await page.locator('.share input[type=text], .share textarea').evaluateAll((els) => els.map((el) => {
      const style = getComputedStyle(el);
      return { id: el.id, color: style.color, background: style.backgroundColor, value: el.value };
    }));
    assert.ok(fields.length >= 3);
    for (const field of fields) {
      assert.notEqual(field.color, field.background, `${mode}: ${field.id} text is the colour of its background`);
      const [r, g, b] = PALETTES[mode].ink.slice(1).match(/../g).map((x) => parseInt(x, 16));
      assert.equal(field.color, `rgb(${r}, ${g}, ${b})`, `${mode}: ${field.id} text should use the voice's ink`);
    }
    assert.equal(fields.find((f) => f.id === 'field-hero').value, fullDraft(facts)[mode].hero);
  }
});

test('the screen invites trying each voice and says the boxes edit the card', async (t) => {
  const { page } = await open(t);
  assert.match(await page.locator('[data-mode-hint] > span:not(.arrow)').innerText(), /^Same numbers, three verdicts\. Try each voice\.$/);
  assert.ok(await page.getByRole('heading', { name: 'Edit your card' }).isVisible());
  assert.match(await page.locator('.editor-head').innerText(), /Every box below is a line on the card/);
});

test('editing a field outlines its part of the card preview', async (t) => {
  const { page } = await open(t);
  const highlight = page.locator('.zone-highlight');
  await page.mouse.move(0, 0);
  await page.locator('body').evaluate(() => document.activeElement?.blur());
  assert.equal(await highlight.isVisible(), false);
  const box = async () => highlight.boundingBox();
  const zoneOnScreen = async (name) => page.locator('[data-preview]').evaluate((canvas, name) => {
    const zone = JSON.parse(canvas.dataset.report).zones[name];
    const rect = canvas.getBoundingClientRect();
    const scale = rect.width / canvas.width;
    return { x: rect.left + ((zone.left + zone.right) / 2) * scale, y: rect.top + ((zone.top + zone.bottom) / 2) * scale };
  }, name);
  const inside = (b, p) => p.x > b.x && p.x < b.x + b.width && p.y > b.y && p.y < b.y + b.height;

  for (const [label, zone] of [['Main line on the card', 'hero'], ['Line under your archetype', 'subtitle'], [/^3am Club/, 'badges']]) {
    await (typeof label === 'string' ? page.getByLabel(label) : page.getByRole('checkbox', { name: label })).focus();
    await highlight.waitFor({ state: 'visible' });
    assert.ok(inside(await box(), await zoneOnScreen(zone)), `${label} should outline the ${zone}`);
  }
  await page.getByLabel('The post to share with your card').focus();
  await highlight.waitFor({ state: 'hidden' });
});

test('badges are picked and ordered next to the card, at most three, the same in every voice', async (t) => {
  const { page } = await open(t);
  const onCard = async () => {
    const { texts } = await report(page);
    return [...THREE_BADGES, FOURTH_BADGE].map((b) => b.name).filter((name) => texts.includes(name))
      .sort((a, b) => texts.indexOf(a) - texts.indexOf(b));
  };
  const count = page.locator('[data-badge-count]');

  // The strongest three start on the card, each with its proof line.
  assert.deepEqual(await onCard(), ['3am Club', 'Streak', 'Big Cleanup']);
  assert.ok((await report(page)).texts.includes('Coded 21 days in a row'));
  assert.match(await count.innerText(), /^3 of 3 on the card · untick one to swap$/);
  assert.equal(await page.getByRole('checkbox', { name: /^Says Please/ }).isDisabled(), true, 'a fourth cannot be ticked');

  // Swap one out, then move the new one to the top.
  await page.getByRole('checkbox', { name: /^Streak/ }).uncheck();
  assert.match(await count.innerText(), /^2 of 3 on the card$/);
  await page.getByRole('checkbox', { name: /^Says Please/ }).check();
  assert.deepEqual(await onCard(), ['3am Club', 'Big Cleanup', 'Says Please']);
  await page.getByRole('button', { name: 'Move Says Please up' }).click();
  await page.getByRole('button', { name: 'Move Says Please up' }).click();
  assert.deepEqual(await onCard(), ['Says Please', '3am Club', 'Big Cleanup']);
  assert.equal(await page.getByRole('button', { name: 'Move Says Please up' }).isDisabled(), true);

  // Changing the badges means checking the card again.
  assert.equal(await page.getByLabel('I checked the card and the post.').isChecked(), false);

  // Badges are facts, so every voice shows the same ones.
  await page.getByRole('button', { name: 'Spicy', exact: true }).click();
  assert.deepEqual(await onCard(), ['Says Please', '3am Club', 'Big Cleanup']);

  await page.getByRole('button', { name: 'Reset to the best three' }).click();
  assert.deepEqual(await onCard(), ['3am Club', 'Streak', 'Big Cleanup']);
});

test('the post sits in its own section under the card and stays readable in every voice', async (t) => {
  const { page } = await open(t);
  const card = await page.locator('[data-preview]').boundingBox();
  const post = await page.getByLabel('The post to share with your card').boundingBox();
  assert.ok(post.y > card.y + card.height, 'the post should be below the card');
  assert.equal(await page.locator('.share-editor #field-post').count(), 0, 'the post is not one of the card fields');
  assert.match(await page.locator('.post-section').innerText(), /Not sure what to write\? Use this\./);
  for (const mode of VOICE_MODES) {
    await page.getByRole('button', { name: MODES[mode].label, exact: true }).click();
    const field = page.getByLabel('The post to share with your card');
    const { color, background } = await field.evaluate((el) => ({ color: getComputedStyle(el).color, background: getComputedStyle(el).backgroundColor }));
    const [r, g, b] = PALETTES[mode].panel.slice(1).match(/../g).map((x) => parseInt(x, 16));
    assert.equal(background, `rgb(${r}, ${g}, ${b})`, `${mode}: the post box uses the voice's panel`);
    assert.notEqual(color, background);
    assert.equal(await field.inputValue(), fullDraft(facts)[mode].post);
  }
});

test('"Post to LinkedIn" saves the card, copies the post, shows the folder and opens the composer', async (t) => {
  const { page, outDir, revealed, context } = await open(t);
  await confirm(page);
  const popup = context.waitForEvent('page');
  await page.getByRole('button', { name: 'Post to LinkedIn' }).click();
  const composer = await popup;
  await composer.waitForURL('https://www.linkedin.com/feed/?shareActive=true', { timeout: 10_000 });
  await page.locator('[data-status]', { hasText: 'Attach the card in LinkedIn' }).waitFor();

  assert.deepEqual(pngSize(fs.readFileSync(cardFile(outDir, 'celebrate'))), [1080, 1920]);
  assert.equal(await readClipboard(page), fullDraft(facts).celebrate.post);
  assert.deepEqual(revealed, [cardFile(outDir, 'celebrate')]);
  assert.equal(await composer.evaluate(() => window.opener), null, 'the new tab cannot reach back into the page');
});

test('the post fills in when Claude finishes, but never over something the person typed', async (t) => {
  const { page, write } = await open(t, { narration: false });
  assert.equal(await page.getByLabel('The post to share with your card').inputValue(), '');
  assert.match((await page.getByLabel('The post to share with your card').getAttribute('placeholder')) ?? '', /still writing your post/);
  await confirm(page);
  assert.equal(await page.getByRole('button', { name: 'Copy post' }).isDisabled(), true, 'nothing to copy yet');
  assert.equal(await page.getByRole('button', { name: 'Save card' }).isEnabled(), true, 'the card can still be saved');

  await page.getByLabel('Line under your archetype').fill('A hint I typed myself');
  write();
  await page.waitForFunction(() => document.querySelector('#field-post').value.length > 50, null, { timeout: 8000 });
  assert.equal(await page.getByLabel('The post to share with your card').inputValue(), fullDraft(facts).celebrate.post);
  assert.equal(await page.getByLabel('Line under your archetype').inputValue(), 'A hint I typed myself');
});

test('the hero line has room to be read and edited', async (t) => {
  const { page } = await open(t);
  const hero = page.getByLabel('Main line on the card');
  assert.equal(await hero.evaluate((el) => el.tagName), 'TEXTAREA');
  assert.ok((await hero.boundingBox()).height >= 60);
});

test('typing arrow keys in a field does not flip the slides', async (t) => {
  const { page } = await open(t);
  await page.getByLabel('The post to share with your card').click();
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowRight');
  assert.equal(await page.locator('section[data-slide]:not([hidden])').getAttribute('data-slide'), 'share');
});

test('every archetype in every voice, with the longest edited text, never overlaps or runs off the card', async (t) => {
  const { page } = await open(t);
  const names = ARCHETYPES.map((a) => a.name);
  const longest = {
    hero: 'x'.repeat(0) + 'The longest hero line that anyone could type into this box is exactly this long, honestly ok?',
    subtitle: 'with a hint of The Weekend Warrior!!',
    badgeIds: ['big-cleanup', 'absolutely-right', 'commit-storyteller'],
  };
  // The longest names and proof lines there are, with very large numbers.
  const longBadges = [
    { id: 'big-cleanup', name: 'Big Cleanup', proof: 'Deleted 1,234,567 more lines than you added in one commit', value: 1234567, strength: 1 },
    { id: 'absolutely-right', name: '“You’re Absolutely Right”', proof: 'Claude said it to you 123,456 times', value: 123456, strength: 1 },
    { id: 'commit-storyteller', name: 'Commit Storyteller', proof: 'Wrote a 123,456-character commit message', value: 123456, strength: 1 },
  ];
  const found = await page.evaluate(async ({ stats, names, longest, longBadges }) => {
    const { renderCard } = await import('/card-canvas.js');
    const { finalCard, blockedNames } = await import('/share-model.js');
    const { PALETTES, MODES } = await import('/lib.js');
    const problems = [];
    const overlap = (a, b) => a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1;
    const variants = [
      { label: 'longest', edits: longest, big: { lines: 12345678, commits: 12345, activeDays: 366 } },
      { label: 'shortest', edits: { hero: '', subtitle: '', badgeIds: [] }, big: {} },
    ];
    for (const mode of Object.keys(MODES)) {
      for (const name of names) {
        for (const variant of variants) {
          const copy = structuredClone(stats);
          Object.assign(copy.totals, variant.big);
          copy.archetype = { ...copy.archetype, name, hint: { id: 'x', name: 'The Weekend Warrior' } };
          if (variant.label === 'longest') copy.achievements.unlocked = longBadges;
          const { model } = finalCard(copy, mode, undefined, variant.edits, blockedNames(copy, new Set()));
          const canvas = document.createElement('canvas');
          const { zones, fonts } = renderCard(canvas, model, PALETTES[mode]);
          const where = `${mode} / ${name} / ${variant.label}`;
          const keys = Object.keys(zones);
          for (const key of keys) {
            const z = zones[key];
            if (z.left < 0 || z.right > 1080 || z.top < 0 || z.bottom > 1920) problems.push(`${where}: ${key} is off the card`);
          }
          for (let i = 0; i < keys.length; i += 1) {
            for (let j = i + 1; j < keys.length; j += 1) {
              if (overlap(zones[keys[i]], zones[keys[j]])) problems.push(`${where}: ${keys[i]} overlaps ${keys[j]}`);
            }
          }
          // Seen at a quarter size, 20px text needs 80px on the card.
          if (fonts.archetype < 80) problems.push(`${where}: archetype font ${fonts.archetype}px is too small for a thumbnail`);
          if (fonts.stamp < 48) problems.push(`${where}: stamp font ${fonts.stamp}px is too small`);
          if (variant.label === 'longest' && fonts.hero < 44) problems.push(`${where}: hero font ${fonts.hero}px`);
          if (variant.label === 'shortest' && !zones.activity) problems.push(`${where}: the activity strip was left out with room to spare`);
        }
      }
    }
    return problems;
  }, { stats, names, longest, longBadges });
  assert.deepEqual(found, []);
});

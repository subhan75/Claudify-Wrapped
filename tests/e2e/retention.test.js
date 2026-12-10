// "Make 2027 complete", in a real browser. Every settings file here is a throwaway one in the temp
// folder, and each is checked to be test data before use: the real Claude Code settings are never touched.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test, { after, before } from 'node:test';
import { launchBrowser, openDeck } from '../helpers/browser.js';
import { fullStats } from '../helpers/decks.js';
import { assertSandboxed } from '../helpers/sandbox.js';
import { makeHome } from '../helpers/temp.js';

let browser;
before(async () => { browser = await launchBrowser(); });
after(async () => { await browser?.close(); });

const stats = fullStats();
const SETTINGS = '{\n  "model": "opus",\n  "permissions": { "allow": ["Bash(git status)"] },\n  "cleanupPeriodDays": 30\n}\n';

async function open(t, content, { withConfigDir = true } = {}) {
  const configDir = assertSandboxed(makeHome(t));
  const file = path.join(configDir, 'settings.json');
  if (content !== undefined) fs.writeFileSync(file, content);
  const opened = await openDeck(t, browser, stats, { serverOptions: withConfigDir ? { configDir } : {} });
  const writes = [];
  opened.page.on('request', (request) => request.method() === 'POST' && request.url().endsWith('/api/retention') && writes.push(request.url()));
  await opened.page.getByRole('button', { name: 'Read the full review' }).click();
  while ((await opened.page.locator('section[data-slide]:not([hidden])').getAttribute('data-slide')) !== 'next-year') {
    await opened.page.getByRole('button', { name: 'Next slide' }).click();
  }
  return { ...opened, configDir, file, writes };
}

const read = (file) => fs.readFileSync(file, 'utf8');

test('the switch is on the 2027 slide, and the dialog shows exactly what will change before anything does', async (t) => {
  const { page, file, writes, problems } = await open(t, SETTINGS);
  await page.getByRole('button', { name: 'Make 2027 complete' }).click();
  const dialog = page.locator('[data-retention-dialog]');
  await dialog.waitFor({ state: 'visible' });
  const diff = await page.locator('[data-diff]').textContent();
  assert.ok(diff.includes(file), 'names the file');
  assert.ok(diff.includes('- "cleanupPeriodDays": 30'));
  assert.ok(diff.includes('+ "cleanupPeriodDays": 400'));
  const words = await dialog.textContent();
  assert.match(words, /Keep your sessions for 400 days\?/);
  assert.match(words, /Everything else in the file stays exactly as it is/);
  assert.match(words, /private information/);
  assert.equal(read(file), SETTINGS, 'asking changes nothing');
  assert.deepEqual(writes, []);
  assert.deepEqual(problems, []);
});

test('cancelling changes nothing and sends nothing', async (t) => {
  const { page, file, writes, configDir } = await open(t, SETTINGS);
  await page.getByRole('button', { name: 'Make 2027 complete' }).click();
  await page.locator('[data-retention-dialog]').waitFor({ state: 'visible' });
  await page.locator('[data-cancel]').click();
  await page.locator('[data-retention-dialog]').waitFor({ state: 'hidden' });
  assert.equal(read(file), SETTINGS);
  assert.deepEqual(writes, [], 'no write was even attempted');
  assert.deepEqual(fs.readdirSync(configDir), ['settings.json']);
  // Pressing Escape cancels as well.
  await page.getByRole('button', { name: 'Make 2027 complete' }).click();
  // The dialog opens once the server has described the change, so wait for it before pressing Escape.
  await page.locator('[data-retention-dialog]').waitFor({ state: 'visible' });
  await page.keyboard.press('Escape');
  await page.locator('[data-retention-dialog]').waitFor({ state: 'hidden' });
  assert.equal(read(file), SETTINGS);
  assert.deepEqual(writes, []);
});

test('saying yes changes that one value and nothing else, keeps a copy, and says so', async (t) => {
  const { page, file, outDir, writes } = await open(t, SETTINGS);
  await page.getByRole('button', { name: 'Make 2027 complete' }).click();
  await page.locator('[data-confirm]').click();
  await page.locator('[data-retention-status]', { hasText: 'Done. Claude Code will now keep your sessions for 400 days.' }).waitFor();
  assert.equal(read(file), SETTINGS.replace('"cleanupPeriodDays": 30', '"cleanupPeriodDays": 400'));
  assert.equal(read(path.join(outDir, 'backups', 'settings.before.json')), SETTINGS);
  assert.equal(writes.length, 1);

  // Asking again finds nothing left to do, and writes nothing.
  await page.getByRole('button', { name: 'Make 2027 complete' }).click();
  await page.locator('[data-retention-status]', { hasText: 'Already set' }).waitFor();
  assert.equal(await page.locator('[data-retention-dialog]').isVisible(), false);
  assert.equal(writes.length, 1);
});

test('a setting file that does not exist yet is created with just that one line, after asking', async (t) => {
  const { page, file } = await open(t);
  await page.getByRole('button', { name: 'Make 2027 complete' }).click();
  await page.locator('[data-retention-dialog]').waitFor({ state: 'visible' });
  assert.match(await page.locator('[data-retention-dialog]').textContent(), /does not exist yet, so it will be created with just that one line/);
  assert.ok((await page.locator('[data-diff]').textContent()).includes('(not set, so Claude Code uses 30)'));
  assert.ok(!fs.existsSync(file));
  await page.locator('[data-confirm]').click();
  await page.locator('[data-retention-status]', { hasText: 'Done.' }).waitFor();
  assert.equal(read(file), '{\n  "cleanupPeriodDays": 400\n}\n');
});

test('a settings file that is not valid JSON is explained and left exactly as it was', async (t) => {
  const broken = '{ "model": "opus", ';
  const { page, file, writes } = await open(t, broken);
  await page.getByRole('button', { name: 'Make 2027 complete' }).click();
  await page.locator('[data-retention-status]', { hasText: 'not valid JSON' }).waitFor();
  assert.equal(await page.locator('[data-retention-dialog]').isVisible(), false, 'no dialog offers a change that cannot be made');
  assert.equal(read(file), broken);
  assert.deepEqual(writes, []);
});

test('if the setting is already long enough, nothing is offered', async (t) => {
  const { page, file, writes } = await open(t, '{ "cleanupPeriodDays": 999 }\n');
  await page.getByRole('button', { name: 'Make 2027 complete' }).click();
  await page.locator('[data-retention-status]', { hasText: 'Already set: Claude Code keeps your sessions for 999 days' }).waitFor();
  assert.equal(read(file), '{ "cleanupPeriodDays": 999 }\n');
  assert.deepEqual(writes, []);
});

test('without a settings folder the switch is simply not there', async (t) => {
  const { page } = await open(t, SETTINGS, { withConfigDir: false });
  assert.equal(await page.getByRole('button', { name: 'Make 2027 complete' }).count(), 0);
});

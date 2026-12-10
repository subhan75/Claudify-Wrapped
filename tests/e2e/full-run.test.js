// The whole product, as a user runs it: a fresh clone in a skills folder (no npm install), real
// Claude Code files and a real git repository, every command in the skill, the real server, and a
// real browser. Only "Show in folder" and LinkedIn are left out, so nothing opens on the screen.
import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import test, { after, before } from 'node:test';
import { fileURLToPath } from 'node:url';
import { deckFor } from '../../web/lib.js';
import { launchBrowser } from '../helpers/browser.js';
import { fullDraft } from '../helpers/narration.js';
import { pngSize } from '../helpers/png.js';
import { tempDir } from '../helpers/repo.js';
import { assertSandboxed } from '../helpers/sandbox.js';
import { makeWorld } from '../helpers/world.js';

const repoRoot = fileURLToPath(new URL('../../', import.meta.url));

let browser;
before(async () => { browser = await launchBrowser(); });
after(async () => { await browser?.close(); });

/** A fresh clone of the committed project, where a user's skills folder would hold it. */
function cloneIntoSkills(config) {
  const target = path.join(config, 'skills', 'claudify-wrapped');
  execFileSync('git', ['clone', '--quiet', '--no-hardlinks', repoRoot, target]);
  return target;
}

test('installed by cloning: no npm install, the skill sits at the root, and every command in it works', async (t) => {
  const base = tempDir(t);
  const world = makeWorld(base);
  assertSandboxed(world.config);
  const skill = cloneIntoSkills(world.config);
  fs.mkdirSync(world.home, { recursive: true });
  const env = { ...process.env, CLAUDE_CONFIG_DIR: world.config, HOME: world.home, USERPROFILE: world.home };
  const cli = path.join(skill, 'src', 'cli.js');
  const run = (...args) => spawnSync(process.execPath, [cli, ...args], { env, encoding: 'utf8' });

  assert.ok(fs.existsSync(path.join(skill, 'SKILL.md')), 'SKILL.md at the root of the clone');
  assert.ok(!fs.existsSync(path.join(skill, 'node_modules')), 'nothing to install');
  for (const privateFile of ['CLAUDE.md', 'docs', '.env']) assert.ok(!fs.existsSync(path.join(skill, privateFile)), `${privateFile} is not in the repository`);

  // 2. prepare
  const prepared = run('prepare', '--year', '2026');
  assert.equal(prepared.status, 0, prepared.stderr);
  assert.match(prepared.stdout, /Found 6 sessions/);
  assert.match(prepared.stdout, /Found 26 of your commits across 1 repositories, 22 made with Claude/);

  // 5. facts, then Claude's draft (here, the plain lines), then 6. check
  const facts = JSON.parse(run('facts').stdout);
  assert.equal(facts.deck, 'full');
  const wrapped = path.join(world.home, 'wrapped');
  fs.writeFileSync(path.join(wrapped, 'draft.json'), JSON.stringify(fullDraft(facts)));
  const checked = JSON.parse(run('check').stdout);
  assert.deepEqual([checked.status, checked.rejected], ['ready', []]);
  assert.equal(JSON.parse(run('check', '--final').stdout).status, 'ready');

  // 4. serve, then the person uses the deck and the share screen in a browser
  const server = spawn(process.execPath, [cli, 'serve', '--saved', '--no-open', '--mode', 'roast'], { env });
  t.after(() => server.kill());
  const url = await new Promise((resolve, reject) => {
    let out = '';
    const timer = setTimeout(() => reject(new Error(`no address printed: ${out}`)), 20_000);
    server.stdout.on('data', (chunk) => {
      out += chunk;
      const match = out.match(/http:\/\/127\.0\.0\.1:\d+\/#[0-9a-f]+/);
      if (match) {
        clearTimeout(timer);
        resolve(match[0]);
      }
    });
  });

  const context = await browser.newContext({ viewport: { width: 1280, height: 860 }, reducedMotion: 'reduce' });
  t.after(() => context.close());
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: url.split('/#')[0] });
  const page = await context.newPage();
  const problems = [];
  page.on('console', (m) => ['error', 'warning'].includes(m.type()) && problems.push(m.text()));
  page.on('pageerror', (e) => problems.push(e.message));
  await page.goto(url);
  await page.getByRole('button', { name: 'Read the full review' }).click();

  const stats = JSON.parse(fs.readFileSync(path.join(wrapped, 'stats.json'), 'utf8'));
  const ids = deckFor(stats);
  for (const id of ids) {
    assert.equal(await page.locator('section[data-slide]:not([hidden])').getAttribute('data-slide'), id);
    if (id !== ids.at(-1)) await page.getByRole('button', { name: 'Next slide' }).click();
  }
  assert.equal(await page.locator('[data-narration=pending]').count(), 0, 'every narrated slide is filled in');

  await page.getByLabel('I checked the card and the post.').check();
  await page.getByRole('button', { name: 'Save card' }).click();
  await page.locator('[data-status]', { hasText: 'Saved the card to' }).waitFor();
  await page.getByRole('button', { name: 'Copy post' }).click();
  await page.locator('[data-status]', { hasText: 'Copied your post' }).waitFor();

  const card = path.join(wrapped, 'cards', 'claudify-wrapped-2026-roast.png');
  assert.deepEqual(pngSize(fs.readFileSync(card)), [1080, 1920]);
  const clipboard = (await page.evaluate(() => navigator.clipboard.readText())).replaceAll('\r\n', '\n');
  assert.equal(fs.readFileSync(path.join(wrapped, 'posts', 'claudify-wrapped-2026-roast.txt'), 'utf8'), `${clipboard}\n`);
  assert.ok(!clipboard.includes('demo-shop'), 'the repository name stays out of the post');
  assert.deepEqual(problems, []);

  // Everything the product wrote is in the wrapped folder; the Claude folder only gained the clone.
  const written = fs.readdirSync(world.config).sort();
  assert.deepEqual(written, ['history.jsonl', 'projects', 'skills']);
});

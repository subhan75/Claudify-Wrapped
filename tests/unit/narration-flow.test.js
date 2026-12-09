import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { checkKey } from '../../src/narrate/checker.js';
import { buildFacts, buildGuard } from '../../src/narrate/facts.js';
import { mergeDraft } from '../../src/narrate/merge.js';
import { requiredKeys, getKey, setKey } from '../../web/narration.js';
import { commit, many, prompt, session, stats as buildStats, use } from '../helpers/data.js';
import { fullStats, rookieStats, sessionsOnlyStats } from '../helpers/decks.js';
import { fullDraft, prepareFolder } from '../helpers/narration.js';
import { FIXTURES_DIR } from '../helpers/sandbox.js';
import { makeHome } from '../helpers/temp.js';

const root = fileURLToPath(new URL('../../', import.meta.url));
const cli = path.join(root, 'src', 'cli.js');
const read = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));

const VARIANTS = {
  full: fullStats(),
  'sessions only': sessionsOnlyStats(),
  rookie: rookieStats(),
  'nothing at all': buildStats(),
};

test('the facts are small, scrubbed, and list the only numbers that may be used', () => {
  const stats = fullStats();
  stats.moments.saga.opening = 'use sk-ant-api03-AbCdEfGhIjKlMnOpQrStUv and mail dev@example.com';
  const facts = buildFacts(stats);
  const text = JSON.stringify(facts);
  assert.ok(text.length < 12_000, `facts are ${text.length} characters`);
  assert.ok(!text.includes('sk-ant') && !text.includes('dev@example.com'), 'secrets reached the facts');
  assert.ok(facts.numbers.includes('0') && facts.numbers.includes('400') && facts.numbers.includes(String(stats.headline.commits)));
  assert.equal(facts.slots.day, true);
  assert.equal(facts.slots.hero, true);
  for (const part of ['voices', 'rules', 'limits', 'schema']) assert.ok(facts[part], part);
  assert.deepEqual(Object.keys(facts.voices), ['celebrate', 'roast', 'spicy']);
});

test('which slots exist follows the deck', () => {
  assert.deepEqual(Object.values(buildFacts(rookieStats()).slots), [false, false, false, false, false, true, false]);
  assert.equal(buildFacts(sessionsOnlyStats()).slots.day, false);
  assert.equal(buildFacts(sessionsOnlyStats()).slots.relationship, true);
});

test('the guard keeps fingerprints of prompts, never the prompts', () => {
  const stats = fullStats();
  const facts = buildFacts(stats);
  const prompts = [{ text: 'please refactor the payment gateway adapter now' }];
  const guard = buildGuard(stats, facts, prompts);
  assert.ok(guard.promptGrams.length >= 4);
  assert.ok(!JSON.stringify(guard).includes('payment gateway'));
  assert.ok(guard.privateNames.includes('secret-client-app'));
});

for (const [name, stats] of Object.entries(VARIANTS)) {
  test(`${name}: the plain template line for every key passes the same checker`, () => {
    const facts = buildFacts(stats);
    const guard = buildGuard(stats, facts, [{ text: 'add the feature' }, { text: 'no, that is wrong' }, { text: 'please, thanks' }]);
    const keys = requiredKeys(facts.slots);
    assert.ok(keys.length >= 6, 'at the very least a post and a strict post for each voice');
    const draft = fullDraft(facts);
    for (const key of keys) {
      const reasons = checkKey(key, getKey(draft, key), guard);
      assert.deepEqual(reasons, [], key);
    }
  });
}

test('the three voices get different plain lines', () => {
  const facts = buildFacts(fullStats());
  const draft = fullDraft(facts);
  for (const slot of ['day', 'relationship', 'saga', 'post']) {
    const lines = ['celebrate', 'roast', 'spicy'].map((voice) => JSON.stringify(draft[voice][slot]));
    assert.equal(new Set(lines).size, 3, slot);
  }
  assert.deepEqual(['celebrate', 'roast', 'spicy'].map((v) => draft[v].review.rating).length, 3);
});

test('keeps the lines that pass, reports the rest, and a retry only resends what failed', (t) => {
  const { outDir, facts } = prepareFolder(t, fullStats());
  const good = fullDraft(facts);
  const first = structuredClone(good);
  first.celebrate.day = `You made 4711 commits on that day, which was a remarkable day indeed for you.`;
  first.roast.hero = 'Alpha-App wore you out, again and again.';
  delete first.spicy.saga;
  first.extra = { thing: 'ignored' };

  const one = mergeDraft(outDir, first);
  assert.equal(one.status, 'partial');
  assert.deepEqual(one.rejected.map((r) => r.key).sort(), ['celebrate.day', 'roast.hero']);
  assert.match(one.rejected.find((r) => r.key === 'celebrate.day').reasons[0], /invented number: 4711/);
  assert.match(one.rejected.find((r) => r.key === 'roast.hero').reasons[0], /private name/);
  assert.deepEqual(one.missing.sort(), ['celebrate.day', 'roast.hero', 'spicy.saga']);
  assert.ok(one.accepted.length > 15);

  // Retry: only the three failed keys are resent.
  const retry = {};
  for (const key of ['celebrate.day', 'roast.hero', 'spicy.saga']) setKey(retry, key, getKey(good, key));
  const two = mergeDraft(outDir, retry);
  assert.deepEqual([two.status, two.rejected, two.missing], ['ready', [], []]);
  const saved = read(path.join(outDir, 'narration.json'));
  assert.equal(saved.celebrate.day, good.celebrate.day);
  assert.deepEqual(saved.templated, []);
});

test('after the retries, a plain line fills every gap, and says so', (t) => {
  const { outDir, facts } = prepareFolder(t, fullStats());
  const draft = fullDraft(facts);
  draft.roast.day = 'You made 4711 commits, which is not a number that exists anywhere in your facts.';
  delete draft.spicy.post;
  mergeDraft(outDir, draft);
  const done = mergeDraft(outDir, {}, { final: true });
  assert.equal(done.status, 'ready');
  assert.deepEqual(done.filledWithTemplates.sort(), ['roast.day', 'spicy.post']);
  const saved = read(path.join(outDir, 'narration.json'));
  assert.deepEqual(saved.templated, ['roast.day', 'spicy.post']);
  assert.ok(!JSON.stringify(saved).includes('4711'));
  assert.ok(requiredKeys(facts.slots).every((key) => getKey(saved, key) !== undefined));
});

test('a wrongly shaped value is reported, not saved', (t) => {
  const { outDir } = prepareFolder(t, fullStats());
  const report = mergeDraft(outDir, { celebrate: { review: { rating: 'Fine' }, 'next-year': ['only one'] } });
  assert.deepEqual(report.rejected.map((r) => r.key).sort(), ['celebrate.next-year', 'celebrate.review']);
  assert.match(report.rejected[0].reasons[0], /wrong shape/);
  assert.equal(read(path.join(outDir, 'narration.json')).celebrate, undefined);
});

test('the narration file is never half written', (t) => {
  const { outDir, facts } = prepareFolder(t, fullStats());
  mergeDraft(outDir, fullDraft(facts));
  assert.deepEqual(fs.readdirSync(outDir).filter((name) => name.endsWith('.tmp')), []);
  assert.ok(read(path.join(outDir, 'narration.json')).version === 1);
});

function run(args, env) {
  return spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8', env: { ...process.env, ...env } });
}

test('prepare and check work from the command line, and stay inside the home folder', (t) => {
  const home = makeHome(t);
  const data = path.join(makeHome(t), 'claude');
  fs.cpSync(path.join(FIXTURES_DIR, 'claude-home-macos'), data, { recursive: true });
  const env = { HOME: home, USERPROFILE: home, CLAUDE_CONFIG_DIR: data };
  const wrapped = path.join(home, 'wrapped');
  fs.mkdirSync(wrapped, { recursive: true });
  fs.writeFileSync(path.join(wrapped, 'narration.json'), '{"stale":true}');

  const prepared = run(['prepare', '--year', '2026'], env);
  assert.equal(prepared.status, 0, prepared.stderr);
  assert.match(prepared.stdout, /Found \d+ sessions \(.+\)\./);
  assert.match(prepared.stdout, /Your Wrapped covers .+\./);
  assert.match(prepared.stdout, /run the "facts" command/);
  for (const file of ['stats.json', 'facts.json', 'guard.json']) assert.ok(fs.existsSync(path.join(wrapped, file)), file);
  assert.ok(!fs.existsSync(path.join(wrapped, 'narration.json')), 'an old narration must not survive a new scan');

  const facts = read(path.join(wrapped, 'facts.json'));
  fs.writeFileSync(path.join(wrapped, 'draft.json'), JSON.stringify(fullDraft(facts)));
  const printed = run(['facts'], env);
  assert.equal(printed.status, 0, printed.stderr);
  assert.deepEqual(JSON.parse(printed.stdout), facts, '"facts" prints exactly the facts file');
  const checked = run(['check', '--final'], env);
  assert.equal(checked.status, 0, checked.stderr);
  assert.equal(JSON.parse(checked.stdout).status, 'ready');

  const noFacts = run(['facts'], { ...env, HOME: makeHome(t), USERPROFILE: makeHome(t) });
  assert.equal(noFacts.status, 1);
  assert.match(noFacts.stderr, /Run "prepare" first/);
  const missing = run(['check', path.join(home, 'nope.json')], env);
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /Could not read a JSON draft/);
});

test('the skill file matches the command line it drives', () => {
  const skill = fs.readFileSync(path.join(root, 'SKILL.md'), 'utf8');
  const front = Object.fromEntries(skill.match(/^---\n([\s\S]*?)\n---/)[1].split('\n').map((line) => line.split(/:\s+/, 2)));
  assert.equal(front.name, 'claudify-wrapped');
  assert.equal(front['disable-model-invocation'], 'true');
  assert.match(front['allowed-tools'], /Bash\(node "\$\{CLAUDE_SKILL_DIR\}\/src\/cli\.js" \*\)/);
  assert.ok(front.description.length > 20);

});

test('every command and option the skill file uses exists', () => {
  const skill = fs.readFileSync(path.join(root, 'SKILL.md'), 'utf8');
  const usage = spawnSync(process.execPath, [cli, 'nothing'], { encoding: 'utf8' }).stderr;
  const used = [...skill.matchAll(/cli\.js" ([a-z]+)((?: --[a-z-]+)*)/g)];
  assert.ok(used.length >= 4, 'the skill should run at least four commands');
  for (const [, command, flags] of used) {
    assert.match(usage, new RegExp(`^  ${command}\\s`, 'm'), `command "${command}"`);
    for (const flag of flags.trim().split(/\s+/).filter(Boolean)) assert.ok(usage.includes(flag), `flag ${flag}`);
  }
  assert.match(skill, /Give me about 2 minutes\. I'm going to read your year\./);
  assert.match(skill, /Read only that output/);
  assert.match(skill, /at most twice more/i);
});

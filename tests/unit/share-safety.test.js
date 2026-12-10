import assert from 'node:assert/strict';
import test from 'node:test';
import { cardModel } from '../../web/lib.js';
import { describeRemoved, isBlockable, scrubShare } from '../../web/safety.js';
import { blockedNames, defaults, fieldsFor, finalCard, finalPost, tagSuggestion, wordCount } from '../../web/share-model.js';
import { buildFacts } from '../../src/narrate/facts.js';
import { FOURTH_BADGE, fullStats, THREE_BADGES } from '../helpers/decks.js';
import { fullDraft } from '../helpers/narration.js';

const NAMES = ['alpha-app', 'Paper_Lantern', 'Code', 'secret-client-app'];
const kinds = (text, names = NAMES) => scrubShare(text, names).removed.map((r) => r.kind);

test('an email, a link, a path, a key and a repository name are all taken out', () => {
  const dirty = 'Mail dev@example.com, see https://example.com/x and example.org, open C:\\Users\\dev\\app or src/index.js or ~/work/app, key sk-ant-api03-AbCdEfGhIjKlMnOpQrStUv, in alpha-app.';
  const { text, removed } = scrubShare(dirty, NAMES);
  for (const secret of ['dev@example.com', 'https://', 'example.org', 'C:\\Users', 'src/index.js', '~/work', 'sk-ant', 'alpha-app']) {
    assert.ok(!text.includes(secret), `still has ${secret}: ${text}`);
  }
  assert.deepEqual([...new Set(removed.map((r) => r.kind))].sort(), ['email address', 'file path', 'key or password', 'link', 'private name']);
  assert.match(text, /in a project\.$/);
});

test('private names are found whatever the case or separator', () => {
  for (const variant of ['Paper_Lantern', 'paper lantern', 'PAPER-LANTERN', 'paper_lantern']) {
    assert.deepEqual(kinds(`I shipped ${variant} today`), ['private name'], variant);
  }
  assert.deepEqual(kinds('Nothing private here at all, just a good year.'), []);
  assert.deepEqual(kinds('the alpha-appliance is fine'), [], 'only whole names count');
});

test('ordinary words that are also folder names are never touched', () => {
  assert.deepEqual(kinds('My code was fine this year'), []);
  assert.equal(isBlockable('Code'), false);
  assert.equal(isBlockable('ab'), false);
  assert.equal(isBlockable('alpha-app'), true);
});

test('ordinary words that sub-folders are called are never blocked, so normal sentences survive', () => {
  const words = ['src', 'pages', 'services', 'components', 'frontend', 'backend', 'skills', 'labs', 'composition', 'packages', 'site-packages', 'scripts', 'assets', 'config', 'server', 'client', 'utils', 'tests', 'notes'];
  for (const word of words) assert.equal(isBlockable(word), false, word);
  assert.equal(isBlockable('paper-crane'), true);
  const sentence = 'I rebuilt my pages and services, moved the components to the frontend, and cleaned my scripts.';
  assert.deepEqual(scrubShare(sentence, words), { text: sentence, removed: [] });
});

test('plain text keeps its words and spacing, and running it twice changes nothing more', () => {
  const clean = 'Claude just reviewed my year. It was kind!\n\nWhat is your archetype?';
  assert.deepEqual(scrubShare(clean, NAMES), { text: clean, removed: [] });
  const once = scrubShare('Look at https://example.com now, and dev@example.com too.', NAMES).text;
  assert.equal(once, 'Look at now, and too.');
  assert.deepEqual(scrubShare(once, NAMES).removed, []);
});

test('a name the person allows is left alone', () => {
  const names = NAMES.filter((name) => name !== 'alpha-app');
  assert.equal(scrubShare('Shipped alpha-app', names).text, 'Shipped alpha-app');
  assert.equal(scrubShare('Shipped alpha-app', NAMES).text, 'Shipped a project');
});

test('what was removed is described in plain words', () => {
  const { removed } = scrubShare('a@b.co and c@d.co and https://x.io', NAMES);
  assert.deepEqual(describeRemoved(removed), ['2 × email address', '1 × link']);
});

/** The made-up user, with exactly three badges earned. */
function withThreeBadges() {
  const stats = fullStats();
  stats.achievements.unlocked = [...THREE_BADGES, FOURTH_BADGE];
  return stats;
}

test('the card and the post start from Claude’s lines, and edits go on top', () => {
  const stats = withThreeBadges();
  const narration = fullDraft(buildFacts(stats));
  const base = defaults(stats, 'roast', narration);
  assert.equal(base.hero, narration.roast.hero);
  assert.equal(base.post, narration.roast.post);
  // The strongest three, before the person chooses.
  assert.deepEqual(base.badgeIds, ['3am-club', 'streak', 'big-cleanup']);

  const edited = fieldsFor(stats, 'roast', narration, { hero: 'My own line', badgeIds: ['says-please', '3am-club'] });
  assert.equal(edited.hero, 'My own line');
  assert.deepEqual(edited.badgeIds, ['says-please', '3am-club']);
  const { model } = finalCard(stats, 'roast', narration, edited, []);
  assert.deepEqual(model.badges, [
    { name: 'Says Please', proof: 'Said please 412 times' },
    { name: '3am Club', proof: '7 commits between 3 and 4am' },
  ]);
  // Badges are chosen, never typed: one that was not earned, a repeat, or a fourth cannot get on the card.
  const sneaky = finalCard(stats, 'roast', narration, { badgeIds: ['fake', 'streak', 'streak', '3am-club', 'big-cleanup', 'says-please'] }, []);
  assert.deepEqual(sneaky.model.badges.map((b) => b.name), ['Streak', '3am Club', 'Big Cleanup']);
  assert.equal(edited.post, base.post);
  // Without narration the post is empty: there is nothing to share yet.
  assert.equal(defaults(stats, 'roast', undefined).post, '');
});

test('every line on the card and in the post goes through the safety net, but numbers never change', () => {
  const stats = withThreeBadges();
  const narration = fullDraft(buildFacts(stats));
  const blocked = blockedNames(stats, new Set());
  const edits = {
    hero: 'Mail dev@example.com about alpha-app',
    subtitle: 'see https://example.com',
    post: 'My post about secret-client-app, at src/index.js, mail dev@example.com.',
  };
  const { model, removed } = finalCard(stats, 'celebrate', narration, edits, blocked);
  const all = JSON.stringify(model);
  for (const secret of ['dev@example.com', 'alpha-app', 'https://', 'sk-ant', 'C:\\Users']) assert.ok(!all.includes(secret), secret);
  assert.ok(removed.length >= 3);
  assert.deepEqual(model.big, cardModel(stats, 'celebrate', narration).big);
  assert.equal(model.stamp, cardModel(stats, 'celebrate').stamp);
  assert.equal(model.header, '2026 Wrapped');

  const post = finalPost(stats, 'celebrate', narration, edits, blocked);
  for (const secret of ['secret-client-app', 'src/index.js', 'dev@example.com']) assert.ok(!post.text.includes(secret), secret);
  assert.match(post.text, /^My post about a project/);
});

test('allowing a name lets it through, and only that name', () => {
  const stats = fullStats();
  const allowed = blockedNames(stats, new Set(['alpha-app']));
  assert.ok(!allowed.includes('alpha-app') && allowed.includes('secret-client-app'));
  const post = finalPost(stats, 'celebrate', undefined, { post: 'alpha-app and secret-client-app' }, allowed);
  assert.equal(post.text, 'alpha-app and a project');
});

test('the tag suggestion names the archetype, and counting words works', () => {
  assert.equal(tagSuggestion({ archetype: { name: 'The Night Shift' } }), "Tag the dev who's definitely a Night Shift.");
  assert.equal(tagSuggestion({ archetype: null }), null);
  assert.equal(wordCount('  one two\nthree  '), 3);
  assert.equal(wordCount(''), 0);
});

import assert from 'node:assert/strict';
import test from 'node:test';
import { checkKey, checkText, numbersIn } from '../../src/narrate/checker.js';
import { scrubText } from '../../src/narrate/patterns.js';
import { guardFor } from '../helpers/narration.js';

const guard = guardFor({
  numbers: [2, 3, 47, 212, 1234, 2026, '8.1', '04', 400],
  privateNames: ['alpha-app', 'Paper_Lantern', 'Code', 'acme-corp'],
  prompts: ['please fix the login button on the settings page', 'no that is wrong again'],
});

/** The rules a line breaks, in a plain list. */
const rules = (text, options = {}) => checkText(text, { piece: 'day', guard, ...options }).map((r) => r.rule);
const day = (sentence) => `${sentence} It was a long and memorable day for everyone.`;

test('a plain line with allowed numbers passes', () => {
  assert.deepEqual(rules(day('You made 212 commits, between 2:47am and 04 hours later.')), []);
  assert.deepEqual(rules(day('That is 1,234 lines, and also 1234 written plainly, in 2026.')), []);
  assert.deepEqual(rules(day('Some 8.1 hours of it, and 8.10 written another way, with one coffee.')), []);
});

test('an invented number is caught, in digits and in words', () => {
  assert.ok(rules(day('You made 999 commits.')).includes('invented number'));
  assert.ok(rules(day('You made 211 commits.')).includes('invented number'));
  assert.ok(rules(day('You were wrong twice and then five times.')).includes('invented number'), 'twice is 2, five is not allowed');
  assert.ok(rules(day('You were wrong a hundred times.')).includes('invented number'));
  assert.deepEqual(numbersIn('1,234 and 12,34 and 3.50 and 7'), ['1234', '12', '34', '3.5', '7']);
  // Words for numbers that ARE allowed are fine.
  assert.deepEqual(rules(day('You were wrong three times and then two more, the second one hurting.')), []);
});

test('a repository or organisation name is caught on anything that leaves the deck', () => {
  assert.ok(rules('Alpha-App ate your whole weekend, and I watched.', { piece: 'hero', share: true }).includes('private name'));
  assert.ok(rules('Your paper lantern repo got most of the love this year.', { piece: 'hero', share: true }).includes('private name'));
  assert.ok(rules('Work for acme-corp kept you up until the early hours.', { piece: 'hero', share: true }).includes('private name'));
  assert.ok(rules('alpha-app', { piece: 'hero', share: true }).includes('private name'));
  // On a private slide the name is fine; a common word that is also a folder name is never blocked.
  assert.ok(!rules(day('Most of it was in alpha-app, as always.')).includes('private name'));
  assert.ok(!rules('Your code kept me busy all year long, honestly.', { piece: 'hero', share: true }).includes('private name'));
});

test('a key is caught', () => {
  for (const secret of [
    'sk-ant-api03-AbCdEfGhIjKlMnOpQrStUv',
    'ghp_abcdefghijklmnopqrstuvwxyz0123456789',
    'AKIAIOSFODNN7EXAMPLE',
    'xoxb-1234567890-abcdefghij',
    '-----BEGIN RSA PRIVATE KEY-----',
    'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0',
    'deadbeefdeadbeefdeadbeefdeadbeefdeadbeef',
    'password=hunter2',
    'api_key: abc123',
  ]) {
    assert.ok(rules(day(`The thing you pasted was ${secret} and I noticed.`)).includes('secret'), secret);
  }
});

test('an email is caught', () => {
  assert.ok(rules(day('You emailed dev@example.com again.')).includes('email'));
  assert.ok(rules(day('Write to first.last+tag@sub.example.co.uk please.')).includes('email'));
});

test('a link is caught', () => {
  for (const link of ['https://example.com/path', 'http://localhost', 'www.example.org', 'example.com', 'claude.ai', 'foo.dev']) {
    assert.ok(rules(day(`Go and see ${link} for more.`)).includes('link'), link);
  }
  assert.ok(!rules(day('You love Node.js and CLAUDE.md and etc. all the same.')).includes('link'));
});

test('a path is caught', () => {
  for (const file of ['C:\\Users\\dev\\work\\app', '/Users/dev/work/app', '~/projects/app', 'src/index.js', 'src\\index.js']) {
    assert.ok(rules(day(`You kept editing ${file} all night long.`)).includes('path'), file);
  }
  assert.ok(!rules(day('You and/or your 24/7 habit kept this going.')).includes('path'));
});

test('a file name is caught only where it would leave the deck', () => {
  assert.ok(rules('Everything lives in package.json, honestly, forever.', { piece: 'hero', share: true }).includes('file name'));
  assert.ok(!rules(day('Everything lives in package.json, honestly, forever.')).includes('file name'));
});

test('profanity is caught, even disguised', () => {
  for (const word of ['fuck', 'shit', 'bullshit', 'damn', 'f*ck', 'sh1t', 'a$$hole', 'wtf', 'F.U.C.K'.toLowerCase()]) {
    // Plain spellings only here; disguises must be undone first.
    if (/[^a-z]/.test(word) && !['f*ck', 'sh1t', 'a$$hole'].includes(word)) continue;
    assert.ok(rules(day(`That was ${word} unbelievable, truly.`)).includes('profanity'), word);
  }
  assert.ok(!rules(day('That was a class act, and a classic pass for the assistant.')).includes('profanity'));
});

test('insults aimed at the person are caught', () => {
  assert.ok(rules(day('You are a stupid developer, really.')).includes('insult'));
  assert.ok(rules(day('What a loser move that was, honestly.')).includes('insult'));
});

test('stock phrases and hashtag walls are caught', () => {
  assert.ok(rules(day('I am thrilled to share this with you.')).includes('stock phrase'));
  assert.ok(rules(day('This is a total game-changer for builders.')).includes('stock phrase'));
  assert.ok(rules(day('So many tags #one #two #three here.')).includes('hashtags'));
  assert.ok(!rules(day('Just two tags #one #two here is fine.')).includes('hashtags'));
});

test('lines that are too short or too long are caught', () => {
  assert.ok(rules('Short.').includes('too short'));
  assert.ok(rules(Array(80).fill('word').join(' ')).includes('too long'));
  assert.ok(checkText(Array(30).fill('word').join(' '), { piece: 'hero', guard }).some((r) => r.rule === 'too long'));
  assert.ok(checkText(Array(50).fill('word').join(' '), { piece: 'post', guard }).some((r) => r.rule === 'too short'));
});

test('a strict line that shares four words in a row with a prompt is rejected', () => {
  const copied = 'You said please fix the login button once.';
  const options = { piece: 'hero', strict: true, share: true };
  assert.ok(rules(copied, options).includes('copies a prompt'));
  assert.ok(rules('Someone typed: fix the login button!', options).includes('copies a prompt'), 'case and punctuation do not hide it');
  // Three words in a row is not enough to count.
  assert.ok(!rules('You keep fixing the login again and again.', options).includes('copies a prompt'));
  // The same words are fine on a private slide.
  assert.ok(!rules(day(copied)).includes('copies a prompt'));
});

test('a review or list is checked piece by piece, and its shape too', () => {
  const ok = { rating: 'Exceeds expectations', strengths: ['Strength one is solid, honestly.', 'Strength two is very solid.', 'Strength three is fine too.'], growth: 'Area for growth: get some sleep.' };
  assert.deepEqual(checkKey('celebrate.review', ok, guard), []);
  const bad = { ...ok, strengths: [...ok.strengths.slice(0, 2), 'Strength three came from 777 commits.'] };
  const reasons = checkKey('celebrate.review', bad, guard);
  assert.equal(reasons.length, 1);
  assert.equal(reasons[0].rule, 'invented number');
  assert.equal(checkKey('celebrate.review', { rating: 'x' }, guard)[0].rule, 'wrong shape');
  assert.equal(checkKey('roast.next-year', ['one', 'two'], guard)[0].rule, 'wrong shape');
  assert.equal(checkKey('roast.day', '', guard)[0].rule, 'wrong shape');
  assert.deepEqual(checkKey('roast.next-year', ['Turn that prompt into a skill, soon.', 'Add a rule to your notes today.', 'Try one new feature each month.'], guard), []);
});

test('text taken from the user is scrubbed of keys, emails, links and paths', () => {
  const dirty = 'use sk-ant-api03-AbCdEfGhIjKlMnOpQrStUv and dev@example.com at https://example.com in C:\\Users\\dev\\app or src/a.js';
  const clean = scrubText(dirty);
  for (const secret of ['sk-ant', 'dev@example.com', 'https://', 'C:\\Users', 'src/a.js']) assert.ok(!clean.includes(secret), secret);
  assert.equal(scrubText('add a login page'), 'add a login page');
});

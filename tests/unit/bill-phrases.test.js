import assert from 'node:assert/strict';
import test from 'node:test';
import { writtenLength } from '../../src/git/log.js';
import { buildBill } from '../../src/stats/bill.js';
import { countAbsolutelyRight, countPlease, countThanks, isCorrection } from '../../src/stats/phrases.js';

const M = 1_000_000;
const usage = (model, extra = {}) => ({ time: 1, model, input: 0, output: 0, cacheWrite: 0, cacheRead: 0, ...extra });
const cost = (...records) => buildBill(records)?.usd;

test('each kind of token is priced at its own rate', () => {
  const model = 'claude-sonnet-5-5';
  assert.equal(cost(usage(model, { input: M })), 2);
  assert.equal(cost(usage(model, { output: M })), 10);
  assert.equal(cost(usage(model, { cacheWrite: M })), 2.5);
  assert.equal(cost(usage(model, { cacheWrite: M, cacheWrite1h: M })), 4);
  assert.equal(cost(usage(model, { cacheRead: M })), 0.1);
});

test('fast mode, long Haiku prompts and model id variants', () => {
  assert.equal(cost(usage('claude-opus-5-5', { input: M, speed: 'fast' })), 8);
  assert.equal(cost(usage('claude-haiku-5-5', { input: 100_000 })), 0.01);
  assert.equal(cost(usage('claude-haiku-5-5', { input: 200_000 })), 0.1);
  assert.equal(cost(usage('claude-haiku-4-5-20251001', { input: M })), 1);
  assert.equal(cost(usage('claude-opus-5-5[1m]', { input: M })), 4);
});

test('no total is given when too much of it has no known price', () => {
  assert.equal(buildBill([]), null);
  assert.equal(buildBill([usage('claude-mystery', { input: M })]), null);
  const mostlyKnown = buildBill([usage('claude-sonnet-5', { input: 99 * M }), usage('claude-mystery', { input: M })]);
  assert.equal(mostlyKnown.usd, 198);
  assert.equal(mostlyKnown.unpricedTokens, M);
});

test('pushing back counts as a correction', () => {
  for (const text of [
    'no, that is wrong',
    'Nope. Use the other one',
    'that’s not what I asked',
    'it still doesn’t work',
    'the button is not working',
    'you forgot the tests',
    'why did you delete it?',
    'revert that',
    'I said keep it short',
  ]) {
    assert.ok(isCorrection(text), text);
  }
});

test('ordinary requests do not', () => {
  for (const text of [
    'add a login page',
    'no need to add tests',
    'no problem, carry on',
    'note the deadline',
    'make the stop button red',
    'explain why the sky is blue',
    `summarise this: ${'x '.repeat(150)} it is not working`,
  ]) {
    assert.ok(!isCorrection(text), text);
  }
});

test('manners and agreement are counted per occurrence', () => {
  assert.equal(countPlease('Please, pls, PLZ. Pleased to meet you'), 3);
  assert.equal(countThanks('thanks, thank you, thx. thankless'), 3);
  assert.equal(countAbsolutelyRight("You're absolutely right. You are completely right. Turn right."), 2);
});

test('commit message length ignores trailers and tool signatures', () => {
  const message = 'feat: x\n\nCo-Authored-By: Claude <noreply@anthropic.com>\n🤖 Generated with [Claude Code](https://x)\n';
  assert.equal(writtenLength(message), 'feat: x'.length);
});

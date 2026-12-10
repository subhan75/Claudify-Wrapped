import assert from 'node:assert/strict';
import test from 'node:test';
import { ACHIEVEMENTS, defaultBadgeIds } from '../../src/stats/achievements.js';
import { at, commit, many, prompt, session, stats, use } from '../helpers/data.js';

const one = [session(0)];
const withCommit = (extra) => stats({}, [commit(extra)]);
const interrupts = (n) => stats({ sessions: one, interrupts: many(n, () => ({ time: at(3, 2) })) });
const compactions = (auto, manual) =>
  stats({
    sessions: one,
    compactions: [
      ...many(auto, () => ({ time: at(3, 2), trigger: 'auto' })),
      ...many(manual, () => ({ time: at(3, 2), trigger: 'manual' })),
    ],
  });
const comeback = (rounds) =>
  stats(
    {
      sessions: many(rounds, (i) => session(i)),
      prompts: many(rounds, (i) => prompt({ sessionId: `s${i}`, text: 'the login is broken' })),
      toolUses: many(rounds, (i) => use('Edit', { sessionId: `s${i}`, file: 'login.js' })),
    },
    [commit({ time: at(3, 9), subject: 'fix: login' })],
  );
const skills = (n) => stats({ sessions: one, toolUses: many(n, (i) => use('Skill', { skill: `skill-${i}` })) });
const week = (languages) => stats({}, languages.map(([day, name]) => commit({ time: at(3, day), languages: { [name]: 5 } })));

// Each case: [earned at its starting point, not earned just below it]
const CASES = {
  'big-cleanup': [() => withCommit({ added: 5, deleted: 205 }), () => withCommit({ added: 5, deleted: 204 })],
  'team-lead': [3, 2].map((n) => () => stats({ sessions: one, subagentsBySession: { s0: n } })),
  'didnt-give-up': [() => comeback(2), () => comeback(1)],
  'absolutely-right': [10, 9].map((n) => () =>
    stats({ sessions: one, replies: many(n, () => ({ time: at(3, 2), text: 'You’re absolutely right!' })) })),
  streak: [5, 4].map((n) => () => stats({ prompts: many(n, (i) => prompt({ time: at(3, 1 + i) })) })),
  'holiday-shift': [() => withCommit({ time: at(12, 25) }), () => withCommit({ time: at(12, 23) })],
  interrupter: [() => interrupts(10), () => interrupts(9)],
  'says-please': [10, 9].map((n) => () => stats({ prompts: many(n, () => prompt({ text: 'please do it' })) })),
  'marathon-talker': [() => compactions(2, 0), () => compactions(1, 5)],
  '3am-club': [() => withCommit({ time: at(3, 2, 3, 59) }), () => withCommit({ time: at(3, 2, 4, 0) })],
  'friday-shipper': [3, 2].map((n) => () => stats({}, many(n, (i) => commit({ time: at(3, 6, 17, i) })))),
  polyglot: [
    () => week([[2, 'Go'], [3, 'Rust'], [4, 'Ruby']]),
    () => week([[2, 'Go'], [3, 'Rust'], [9, 'Ruby']]),
  ],
  'giant-commit': [20, 19].map((n) => () => withCommit({ filesChanged: n })),
  'skill-collector': [() => skills(2), () => skills(1)],
  'commit-storyteller': [120, 119].map((n) => () => withCommit({ messageLength: n })),
};

const unlocked = (result) => result.achievements.unlocked.map((a) => a.id);
const badgeOf = (result, id) => [...result.achievements.unlocked, ...result.achievements.everyday].find((b) => b.id === id);

test('there are fifteen badges and each has a test at its starting point', () => {
  assert.equal(ACHIEVEMENTS.length, 15);
  assert.deepEqual(Object.keys(CASES).sort(), ACHIEVEMENTS.map((a) => a.id).sort());
  for (const badge of ACHIEVEMENTS) assert.ok(badge.start <= badge.top, `${badge.id} starts above its full bar`);
});

for (const [id, [earns, below]] of Object.entries(CASES)) {
  test(`badge ${id}: earned at its starting point, not below it, with a proof line`, () => {
    const result = earns();
    assert.ok(unlocked(result).includes(id), 'should be earned');
    assert.ok(!unlocked(below()).includes(id), 'should not be earned');
    const badge = badgeOf(result, id);
    // The proof line carries the person's own number, written out.
    assert.ok(badge.proof.includes(badge.value.toLocaleString('en-US')), `${badge.proof} should show ${badge.value}`);
    assert.ok(badge.strength > 0 && badge.strength <= 1);
  });
}

test('proof lines say plainly what was done', () => {
  const please = stats({ prompts: many(14, () => prompt({ text: 'please do it' })) });
  assert.equal(badgeOf(please, 'says-please').proof, 'Said please 14 times');
  const late = withCommit({ time: at(3, 2, 3, 10) });
  assert.equal(badgeOf(late, '3am-club').proof, '1 commit between 3 and 4am');
  const cleanup = withCommit({ added: 10, deleted: 4220 });
  assert.equal(badgeOf(cleanup, 'big-cleanup').proof, 'Deleted 4,210 more lines than you added in one commit');
});

test('earned badges are ranked by how close they get to their full bar, ties rarest first', () => {
  // 3am Club is full at one commit; the cleanup is a fifth of its bar; the message is just past its start.
  const result = stats({}, [commit({ time: at(3, 2, 3), added: 0, deleted: 200, messageLength: 130 })]);
  assert.deepEqual(unlocked(result), ['3am-club', 'commit-storyteller', 'big-cleanup']);
  const strengths = result.achievements.unlocked.map((b) => b.strength);
  assert.deepEqual(strengths, [...strengths].sort((a, b) => b - a));
  assert.equal(result.achievements.locked.length, 12);
  for (const badge of result.achievements.locked) assert.deepEqual(Object.keys(badge), ['id', 'hint']);
});

test('everyday badges come from numbers everyone has', () => {
  const result = stats({ prompts: many(3, (i) => prompt({ time: at(3, 1 + i, 9), text: 'thanks, now the tests' })) });
  const everyday = Object.fromEntries(result.achievements.everyday.map((b) => [b.id, b.proof]));
  assert.equal(everyday['showed-up'], 'Coded with Claude on 3 days');
  assert.equal(everyday['in-conversation'], 'Sent Claude 3 prompts');
  assert.equal(everyday.grateful, 'Thanked Claude 3 times');
  assert.equal(everyday['peak-hours'], 'Most active at 9am');
  assert.equal(everyday['shipped-it'], undefined, 'no commits, so no Shipped It');
});

test('the card always gets three badges when there are numbers to show: the strongest, topped up with everyday ones', () => {
  const light = stats({ prompts: many(12, (i) => prompt({ time: at(3, 1 + (i % 3), 10), text: 'please fix it' })) });
  assert.deepEqual(unlocked(light), ['says-please']);
  assert.deepEqual(defaultBadgeIds(light.achievements), ['says-please', 'showed-up', 'peak-hours']);
});

test('with no data nothing is earned', () => {
  const result = stats();
  assert.deepEqual(unlocked(result), []);
  assert.deepEqual(result.achievements.everyday, []);
});

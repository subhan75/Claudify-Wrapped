import assert from 'node:assert/strict';
import test from 'node:test';
import { ACHIEVEMENTS } from '../../src/stats/achievements.js';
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
const firstSession = (date) => stats({ sessions: one, statsCache: { firstSessionDate: date } });

// Each case: [unlocks, stays locked]
const CASES = {
  'marie-kondo': [() => withCommit({ added: 5, deleted: 1005 }), () => withCommit({ added: 5, deleted: 1004 })],
  'subagent-swarm': [10, 9].map((n) => () => stats({ sessions: one, subagentsBySession: { s0: n } })),
  comeback: [() => comeback(3), () => comeback(2)],
  'absolutely-right': [100, 99].map((n) => () =>
    stats({ sessions: one, replies: many(n, () => ({ time: at(3, 2), text: 'You’re absolutely right!' })) })),
  'iron-streak': [14, 13].map((n) => () => stats({ prompts: many(n, (i) => prompt({ time: at(3, 1 + i) })) })),
  'holiday-hacker': [() => withCommit({ time: at(12, 25) }), () => withCommit({ time: at(12, 23) })],
  'esc-enthusiast': [() => interrupts(50), () => interrupts(49)],
  polite: [100, 99].map((n) => () => stats({ prompts: many(n, () => prompt({ text: 'please do it' })) })),
  'context-overflow': [() => compactions(10, 0), () => compactions(9, 5)],
  'three-am': [() => withCommit({ time: at(3, 2, 3, 59) }), () => withCommit({ time: at(3, 2, 4, 0) })],
  'ship-it-friday': [10, 9].map((n) => () => stats({}, many(n, (i) => commit({ time: at(3, 6, 17, i) })))),
  'polyglot-week': [
    () => week([[2, 'Go'], [3, 'Rust'], [4, 'Ruby'], [5, 'Python'], [8, 'C']]),
    () => week([[2, 'Go'], [3, 'Rust'], [4, 'Ruby'], [5, 'Python'], [9, 'C']]),
  ],
  'monorepo-mood': [50, 49].map((n) => () => withCommit({ filesChanged: n })),
  'skill-collector': [() => skills(5), () => skills(4)],
  'commit-poet': [201, 200].map((n) => () => withCommit({ messageLength: n })),
  'hello-world': [() => firstSession('2026-02-10T09:00:00.000Z'), () => firstSession('2025-02-10T09:00:00.000Z')],
};

const unlocked = (result) => result.achievements.unlocked.map((a) => a.id);

test('there are sixteen badges and each has a threshold test', () => {
  assert.equal(ACHIEVEMENTS.length, 16);
  assert.deepEqual(Object.keys(CASES).sort(), ACHIEVEMENTS.map((a) => a.id).sort());
});

for (const [id, [unlocks, below]] of Object.entries(CASES)) {
  test(`badge ${id}: unlocked at the threshold, locked below it`, () => {
    assert.ok(unlocked(unlocks()).includes(id), 'should unlock');
    assert.ok(!unlocked(below()).includes(id), 'should stay locked');
  });
}

test('locked badges show a hint, not their name, and unlocked ones are listed rarest first', () => {
  const result = stats({}, [commit({ time: at(3, 2, 3), deleted: 2000, messageLength: 300 })]);
  assert.deepEqual(unlocked(result), ['marie-kondo', 'three-am', 'commit-poet']);
  assert.equal(result.achievements.locked.length, 13);
  for (const badge of result.achievements.locked) assert.deepEqual(Object.keys(badge), ['id', 'hint']);
});

test('with no data nothing is unlocked', () => {
  assert.deepEqual(unlocked(stats()), []);
});

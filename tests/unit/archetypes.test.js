import assert from 'node:assert/strict';
import test from 'node:test';
import { ARCHETYPES } from '../../src/stats/archetypes.js';
import { at, commit, many, prompt, session, stats, use } from '../helpers/data.js';

// Under five sessions with no git is a "Rookie", so these users have one commit.
const established = (claude, commits = [commit()]) => stats(claude, commits);

const sessions = (count, minutes = 30) => many(count, (i) => session(i, { minutes }));
const edits = (count, files) => many(count, (i) => use('Edit', { file: `f${i % files}.js` }));
const reads = (count) => many(count, (i) => use('Read', { file: `r${i}.js` }));
const languages = (counts) => Object.fromEntries(['JavaScript', 'Python', 'Go', 'Rust', 'Ruby'].map((n, i) => [n, counts[i]]));

// Each case: data exactly at (or just over) the threshold, then just below it.
const CASES = {
  'night-shift': [7, 6].map((night) => () =>
    established({ prompts: many(19, (i) => prompt({ time: at(3, 2, i < night ? 23 : 12, i) })) })),
  micromanager: [6, 5].map((wrong) => () =>
    established({ prompts: many(20, (i) => prompt({ sessionId: `s${i % 2}`, text: i < wrong ? 'no, that is wrong' : 'add it' })) })),
  delegator: [5, 6].map((count) => () => stats({ sessions: sessions(count), subagentsBySession: { s0: 5 } })),
  'vibe-coder': [10, 11].map((count) => () =>
    established({ sessions: sessions(1), toolUses: [...edits(20, 20), ...reads(count)], prompts: many(20, (i) => prompt({ text: i ? 'add it' : 'no, wrong' })) })),
  archaeologist: [5, 6].map((count) => () => established({ sessions: sessions(1), toolUses: [...edits(count, count), ...reads(20)] })),
  shipper: [4, 5].map((days) => () => stats({}, many(20, (i) => commit({ time: at(3, 2 + (i % days), 12, i) })))),
  perfectionist: [4, 5].map((files) => () => established({ sessions: sessions(1), toolUses: edits(20, files) })),
  polyglot: [50, 49].map((last) => () => stats({}, [commit({ languages: languages([60, 60, 60, 60, last]) })])),
  explorer: [10, 9].map((count) => () => stats({}, many(count, (i) => commit({ repo: i })))),
  marathoner: [120, 119].map((minutes) => () => established({ sessions: sessions(3, minutes) })),
  speedrunner: [25, 24].map((files) => () => stats({ sessions: sessions(5, 20), toolUses: edits(files, files) })),
  'weekend-warrior': [8, 7].map((weekend) => () =>
    established({ prompts: many(19, (i) => prompt({ time: at(3, i < weekend ? 7 : 2, 12, i) })) })),
};

test('there are twelve archetypes and each has a threshold test', () => {
  assert.equal(ARCHETYPES.length, 12);
  assert.deepEqual(Object.keys(CASES).sort(), ARCHETYPES.map((a) => a.id).sort());
});

for (const [id, [reached, below]] of Object.entries(CASES)) {
  test(`archetype ${id}: reached at the threshold, not below it`, () => {
    assert.ok(reached().archetype.qualified.includes(id), 'should qualify');
    assert.ok(!below().archetype.qualified.includes(id), 'should not qualify');
  });
}

test('the highest score wins, the runner-up is the hint, and three stats explain it', () => {
  const result = stats(
    { sessions: sessions(3, 480) }, // 4 times the Marathoner threshold
    many(20, (i) => commit({ time: at(3, 2 + (i % 4)) })), // exactly the Shipper threshold
  ).archetype;
  assert.equal(result.id, 'marathoner');
  assert.equal(result.hint.id, 'shipper');
  assert.equal(result.evidence.length, 2);
});

test('when nothing reaches its threshold the closest rule is used', () => {
  const result = established({ sessions: sessions(3, 100) }).archetype;
  assert.equal(result.id, 'marathoner');
  assert.deepEqual(result.qualified, []);
});

test('a handful of events is not enough to call someone a night owl', () => {
  const result = stats({ prompts: many(5, () => prompt({ time: at(3, 2, 1) })) }, many(1, () => commit({ time: at(3, 2, 1) })));
  assert.ok(!result.archetype.qualified.includes('night-shift'));
});

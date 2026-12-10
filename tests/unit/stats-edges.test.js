// One test per row of the spec's edge-case table, plus the commit-count fallback.
import assert from 'node:assert/strict';
import test from 'node:test';
import { at, commit, many, prompt, session, stats, use } from '../helpers/data.js';

const sessions = (n, start = at(3, 2)) => many(n, (i) => session(i, { start: start + i * 86_400_000 }));
const tagged = (n, start = at(3, 3)) => many(n, (i) => commit({ time: start + i * 3_600_000 }));

test('full picture: back to January', () => {
  const result = stats({ sessions: sessions(6, at(11, 10)) }, tagged(25, at(1, 5)));
  assert.equal(result.deck, 'full');
  assert.equal(result.coverage.framing, 'I remember your whole year.');
});

test('git starts mid-year: the deck starts at the first commit made together', () => {
  const result = stats({ sessions: sessions(6, at(11, 10)) }, tagged(25));
  assert.equal(result.coverage.framing, 'Your Wrapped starts Mar 3, the day we first shipped together.');
  assert.equal(result.coverage.overall.label, 'Mar 3 – Nov 15');
});

test('sessions only: git slides are left out and the headline uses session stats', () => {
  const result = stats({ sessions: sessions(6), toolUses: [use('Edit', { file: 'a.js' })] });
  assert.equal(result.deck, 'sessions-only');
  assert.equal(result.coverage.framing, "I only remember 6 days. Here's what that looks like.");
  assert.deepEqual(result.headline, { sessions: 6, activeHours: 3, filesEdited: 1 });
  assert.equal(result.stack, undefined);
  assert.equal(result.moments.day, null);
});

test('prompt history alone still gives a headline', () => {
  const result = stats({ prompts: many(8, (i) => prompt({ sessionId: `s${i}`, time: at(3, 2 + i) })) });
  assert.equal(result.deck, 'sessions-only');
  assert.deepEqual(result.headline, { prompts: 8, activeDays: 8 });
});

test('a quiet month in the middle is named', () => {
  const result = stats({ prompts: [prompt({ time: at(5, 10) }), prompt({ time: at(7, 10) })] }, tagged(1, at(4, 1)));
  assert.deepEqual(result.coverage.quietMonths, ['Jun']);
});

test('rookie: under five sessions and no git', () => {
  const result = stats({ sessions: sessions(2) });
  assert.equal(result.deck, 'rookie');
  assert.equal(result.archetype.name, 'The Rookie');
  assert.equal(result.coverage.framing, "You're early. Here's your first 2 days.");
});

test('co-author trailer turned off: all commits are counted, and it says so', () => {
  const result = stats(
    { sessions: sessions(6), toolUses: [use('Bash', { runsGitCommit: true })] },
    many(5, () => commit({ tagged: false })),
  );
  assert.equal(result.basis.kind, 'trailer-off');
  assert.equal(result.coverage.framing, 'Counting all commits in repos we worked on together.');
  assert.equal(result.totals.commits, 5);
});

test('only this machine is claimed', () => {
  assert.equal(stats().coverage.machine, 'This machine only.');
});

test('under 20 Claude commits the git slides use all commits, labelled', () => {
  const others = many(5, () => commit({ tagged: false, added: 100 }));
  const few = stats({}, [...tagged(19), ...others]);
  assert.deepEqual(few.basis, { kind: 'all', label: 'all your commits' });
  assert.equal(few.totals.commits, 24);

  const enough = stats({}, [...tagged(20), ...others]);
  assert.deepEqual(enough.basis, { kind: 'claude', label: 'commits made with Claude' });
  assert.equal(enough.totals.commits, 20);
  assert.equal(enough.totals.lines, 200);
  // The headline always shows both numbers.
  assert.deepEqual([enough.headline.commits, enough.headline.withClaude], [25, 20]);
});

test('the commit-share message follows the decided bands', () => {
  const message = (withClaude, total) =>
    stats({}, many(total, (i) => commit({ tagged: i < withClaude }))).headline.message;
  assert.equal(message(9, 100), 'Mostly you. I was the occasional second opinion.');
  assert.equal(message(10, 100), 'A real tag team.');
  assert.equal(message(50, 100), 'A real tag team.');
  assert.equal(message(51, 100), 'My name is on more of this than not.');
});

test('what cannot be measured is absent, not zero', () => {
  const historyOnly = stats({ prompts: [prompt({ text: 'please' })] });
  for (const key of ['toolbox', 'bill', 'stack']) assert.equal(historyOnly[key], undefined, key);
  assert.deepEqual(Object.keys(historyOnly.relationship), ['prompts', 'corrections', 'please', 'thanks']);
  assert.deepEqual(Object.keys(historyOnly.totals), ['activeDays']);

  const gitOnly = stats({}, tagged(3));
  assert.equal(gitOnly.relationship, undefined);
  assert.equal(gitOnly.toolbox, undefined);
});

test('nothing at all still produces a result', () => {
  const result = stats();
  assert.equal(result.deck, 'rookie');
  assert.equal(result.coverage.overall, null);
  assert.deepEqual(result.coverage.quietMonths, []);
  assert.equal(result.clock, undefined);
});

test('data from other years is left out', () => {
  const lastYear = new Date(2025, 5, 1).getTime();
  const result = stats({ prompts: [prompt({ time: lastYear }), prompt()] }, [commit({ time: lastYear })]);
  assert.equal(result.relationship.corrections, 0);
  assert.equal(result.totals.commits, undefined);
  assert.equal(result.coverage.overall.label, 'Mar 2 – Mar 2');
});

test('the day with most commits runs from 4am to 4am', () => {
  const commits = [at(3, 2, 9, 4), at(3, 2, 23), at(3, 3, 2, 47), at(3, 3, 10)].map((time) => commit({ time }));
  const { day } = stats({}, commits).moments;
  assert.deepEqual([day.date, day.commits, day.started, day.stopped], ['2026-03-02', 3, '9:04am', '2:47am']);
});

test('the clock names the busiest hour', () => {
  const { clock } = stats({}, [at(3, 2, 1), at(3, 3, 1), at(3, 4, 14)].map((time) => commit({ time })));
  assert.equal(clock.label, "You're a 1am person.");
  assert.equal(clock.grid[0][1], 1);
  assert.equal(Math.round(clock.afterMidnightShare * 100), 67);
});

test('the clock label reads as English: "an 8am", "an 11pm", "a 6pm"', () => {
  const label = (hour) => stats({}, [commit({ time: at(3, 2, hour) })]).clock.label;
  assert.equal(label(8), "You're an 8am person.");
  assert.equal(label(23), "You're an 11pm person.");
  assert.equal(label(18), "You're a 6pm person.");
});

test('each top repository shows your commits and those made with Claude, never one bare number', () => {
  const commits = [
    ...tagged(20).map((c) => ({ ...c, repo: 0 })),
    ...many(30, () => commit({ tagged: false, repo: 0 })),
  ];
  assert.deepEqual(stats({}, commits).stack.topRepos, [{ name: 'sample-app', yours: 50, withClaude: 20 }]);
});

test('the relationship numbers include how many prompts you typed', () => {
  const result = stats({ prompts: many(7, () => prompt()) });
  assert.equal(result.relationship.prompts, 7);
});

test('the headline counts every repository your commits are in, not only the ones with Claude', () => {
  const commits = [
    ...many(20, (i) => commit({ repo: 0, time: at(3, 2 + (i % 5)) })),
    ...many(6, (i) => commit({ repo: 1 + (i % 3), tagged: false })),
  ];
  const result = stats({}, commits);
  assert.equal(result.headline.repos, 4);
  assert.equal(result.stack.repos, 1, 'the stack slide is about the commits made with Claude');
});

test('the product’s own name is never treated as a private name', () => {
  const result = stats({ projects: ['/home/me/work/claudify-wrapped', '/home/me/work/Claudify_Wrapped', '/home/me/work/secret-client'] }, [], {
    privateNames: ['Claudify-Wrapped', 'claudify wrapped', 'secret-client-app'],
  });
  assert.deepEqual(result.privateNames, ['secret-client', 'secret-client-app']);
});

test('the opening file: one entry per active day, and the earliest prompt of the year', () => {
  const prompts = [
    prompt({ sessionId: 'b', time: at(4, 9, 14), text: 'second  thing\nto do' }),
    prompt({ sessionId: 'a', time: at(3, 2, 22, 41), text: 'first   thing\r\n please' }),
    prompt({ sessionId: 'c', time: at(4, 9, 15) }),
  ];
  const result = stats({ prompts, sessions: sessions(2, at(5, 1)) }, tagged(2, at(6, 1)));
  assert.equal(Object.keys(result.file.days).length, result.totals.activeDays);
  assert.equal(result.file.days['2026-04-09'], 2);
  assert.deepEqual(Object.keys(result.file.days), [...Object.keys(result.file.days)].sort());
  assert.deepEqual(result.file.firstPrompt, { label: 'Mar 2', time: '10:41pm', text: 'first thing please' });
  assert.equal(result.file.sessions, 2);
});

test('the opening file clips a long first prompt and copes with no prompts at all', () => {
  const long = stats({ prompts: [prompt({ time: at(3, 2), text: 'x'.repeat(400) })] });
  assert.equal(long.file.firstPrompt.text, `${'x'.repeat(160)}…`);
  assert.equal(long.file.sessions, undefined);
  const none = stats({ sessions: sessions(3) });
  assert.equal(none.file.firstPrompt, null);
  assert.equal(Object.keys(none.file.days).length, none.totals.activeDays);
});

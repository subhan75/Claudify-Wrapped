// Made-up stats for the three kinds of deck, built through the real stats engine.
import { at, commit, many, prompt, session, stats, use } from './data.js';

const PROJECT = '/Users/dev/work/secret-client-app';

const hours = (i) => [9, 10, 14, 23, 1][i % 5];

function sessionData(count, extra = {}) {
  return {
    sessions: many(count, (i) => session(i, { start: at(3, 2 + i * 7), minutes: 40 + i * 10, project: PROJECT })),
    toolUses: [
      ...many(30, (i) => use('Edit', { sessionId: `s${i % count}`, file: `src/file${i % 9}.js` })),
      ...many(14, (i) => use('Read', { sessionId: `s${i % count}`, file: `src/read${i}.js` })),
      ...many(21, () => use('Bash')),
      use('Skill', { skill: 'review' }),
    ],
    usage: many(3, (i) => ({
      time: at(3, 3 + i), model: 'claude-sonnet-5-5', input: 4_000, output: 2_000_000, cacheWrite: 500_000, cacheRead: 80_000_000,
    })),
    replies: many(4, () => ({ time: at(3, 3), text: "You're absolutely right." })),
    interrupts: many(5, () => ({ time: at(3, 3) })),
    subagentsBySession: { s0: 2 },
    projects: [PROJECT],
    ...extra,
  };
}

/** Plenty of everything: git, sessions, prompts with enough pushback for the argument hero line. */
export function fullStats() {
  const prompts = many(60, (i) =>
    prompt({
      sessionId: `s${i % 6}`,
      time: at(3 + (i % 8), 2 + (i % 20), hours(i), i),
      text: i % 4 === 0 ? 'no, that is wrong' : i === 5 ? 'please, thanks' : 'add the feature',
      project: PROJECT,
    }),
  );
  const commits = many(30, (i) =>
    commit({
      time: at(3 + (i % 8), 3 + (i % 15), hours(i), i),
      repo: i % 3,
      added: 40 + i,
      deleted: i % 7,
      languages: { JavaScript: 30 + i, Python: 10 },
      subject: i % 5 === 0 ? 'fix: the thing' : 'feat: more',
    }),
  );
  return stats(
    { prompts, ...sessionData(6) },
    commits,
    { repos: [{ id: 0, name: 'alpha-app' }, { id: 1, name: 'beta-api' }, { id: 2, name: 'gamma-site' }], privateNames: ['alpha-app'] },
  );
}

/** No git at all: the headline uses session numbers and the git slides are left out. */
export function sessionsOnlyStats() {
  const prompts = many(8, (i) => prompt({ sessionId: `s${i % 6}`, time: at(4, 2 + i), project: PROJECT }));
  return stats({ prompts, ...sessionData(6) });
}

/** Fewer than five sessions and no git: the short Rookie deck. */
export function rookieStats() {
  return stats({
    prompts: many(3, (i) => prompt({ sessionId: `s${i % 2}`, time: at(5, 2 + i) })),
    ...sessionData(2),
    statsCache: { firstSessionDate: '2026-05-02T09:00:00.000Z' },
  });
}

export const MALICIOUS = '<img src=x onerror="window.__xss=1"><script>window.__xss=1</script>';

/** The same stats with hostile text planted wherever the deck shows the user's own words. */
export function withHostileText(source) {
  const copy = structuredClone(source);
  copy.moments.saga = { ...copy.moments.saga, opening: MALICIOUS, project: MALICIOUS };
  copy.stack.topRepos[0].name = MALICIOUS;
  copy.toolbox.topSkills = [{ name: MALICIOUS, count: 3 }];
  copy.nextYear.unusedFeatures = [MALICIOUS];
  copy.file.firstPrompt = { ...copy.file.firstPrompt, text: MALICIOUS };
  return copy;
}

/** Three earned badges, shaped as the stats engine builds them, strongest first. */
export const THREE_BADGES = [
  { id: '3am-club', name: '3am Club', proof: '7 commits between 3 and 4am', value: 7, strength: 1 },
  { id: 'streak', name: 'Streak', proof: 'Coded 21 days in a row', value: 21, strength: 1 },
  { id: 'big-cleanup', name: 'Big Cleanup', proof: 'Deleted 4,210 more lines than you added in one commit', value: 4210, strength: 1 },
];

/** A fourth one, to show the card never holds more than three. */
export const FOURTH_BADGE = { id: 'says-please', name: 'Says Please', proof: 'Said please 412 times', value: 412, strength: 1 };

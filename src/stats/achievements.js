// Listed rarest first: the story card shows the first three that are unlocked.

const badge = (id, name, hint, test) => ({ id, name, hint, test });
// An unmeasured value is undefined, which never unlocks anything.
const has = (key, threshold) => (m) => m[key] >= threshold;

export const ACHIEVEMENTS = [
  badge('marie-kondo', 'Marie Kondo', 'Delete far more than you add, in one go.', has('biggestCleanup', 1000)),
  badge('subagent-swarm', 'Subagent Swarm', 'Send in a crowd of helpers at once.', has('mostSubagentsInOneSession', 10)),
  badge('comeback', 'The Comeback', 'Keep going back to a broken file until it gives in.', has('comebackRounds', 3)),
  badge('absolutely-right', 'Absolutely Right', 'Be right. Very often.', has('absolutelyRight', 100)),
  badge('iron-streak', 'Iron Streak', 'Show up two weeks running.', has('streak', 14)),
  badge('holiday-hacker', 'Holiday Hacker', 'Commit when everyone else is celebrating.', has('holidayCommits', 1)),
  badge('esc-enthusiast', 'Esc Key Enthusiast', 'Cut me off. A lot.', has('interrupts', 50)),
  badge('polite', 'Polite to a Fault', 'Mind your manners.', has('please', 100)),
  badge('context-overflow', 'Context Overflow', 'Talk until I run out of room.', has('autoCompactions', 10)),
  badge('three-am', '3am Club', 'Some commits only happen in the dark.', has('threeAmCommits', 1)),
  badge('ship-it-friday', 'Ship It Friday', 'Friday evenings are for shipping.', has('fridayEveningCommits', 10)),
  badge('polyglot-week', 'Polyglot Week', 'Speak many languages in seven days.', has('mostLanguagesInOneWeek', 5)),
  badge('monorepo-mood', 'Monorepo Mood', 'Touch everything at once.', has('mostFilesInCommit', 50)),
  badge('skill-collector', 'Skill Collector', 'Teach me a few tricks.', (m) => m.skills?.length >= 5),
  badge('commit-poet', 'Commit Poet', 'Write a commit message worth reading.', has('longestCommitMessage', 201)),
  badge('hello-world', 'Hello World', 'Everyone starts somewhere.', (m) => m.firstSessionInWindow !== undefined),
];

export function buildAchievements(metrics) {
  const unlocked = [];
  const locked = [];
  for (const { id, name, hint, test } of ACHIEVEMENTS) {
    if (test(metrics)) unlocked.push({ id, name });
    else locked.push({ id, hint });
  }
  return { total: ACHIEVEMENTS.length, unlocked, locked };
}

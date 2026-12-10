// Badges: deterministic rules over the metrics. Each one says plainly what was done and
// carries a proof line with the person's own number, so nothing needs decoding.
//
// A badge is earned from a low starting point (`start`), so a light year still earns some,
// and is ranked by how close it gets to its full bar (`top`). The story card shows the
// strongest three; "everyday" badges, from numbers everyone has, only fill the gaps.

const fmt = (n) => n.toLocaleString('en-US');
const times = (n, one, many) => `${fmt(n)} ${n === 1 ? one : many}`;

const badge = (id, name, hint, key, start, top, proof) => ({ id, name, hint, key, start, top, proof });

// Listed rarest first: the order breaks ties between equally strong badges.
export const ACHIEVEMENTS = [
  badge('big-cleanup', 'Big Cleanup', 'Delete far more than you add, in one commit.', 'biggestCleanup', 200, 1000,
    (n) => `Deleted ${fmt(n)} more lines than you added in one commit`),
  badge('team-lead', 'Team Lead', 'Send a team of subagents into one session.', 'mostSubagentsInOneSession', 3, 10,
    (n) => `Ran ${fmt(n)} subagents in one session`),
  badge('didnt-give-up', 'Didn’t Give Up', 'Keep going back to a broken file until it works.', 'comebackRounds', 2, 3,
    (n) => `Went back to one broken file ${fmt(n)} times`),
  badge('absolutely-right', '“You’re Absolutely Right”', 'Hear Claude say it, again and again.', 'absolutelyRight', 10, 100,
    (n) => `Claude said it to you ${times(n, 'time', 'times')}`),
  badge('streak', 'Streak', 'Code with Claude day after day.', 'streak', 5, 14,
    (n) => `Coded ${fmt(n)} days in a row`),
  badge('holiday-shift', 'Holiday Shift', 'Commit on a public holiday.', 'holidayCommits', 1, 1,
    (n) => `${times(n, 'commit', 'commits')} on a public holiday`),
  badge('interrupter', 'Interrupter', 'Stop Claude mid-answer. Often.', 'interrupts', 10, 50,
    (n) => `Stopped Claude mid-answer ${times(n, 'time', 'times')}`),
  badge('says-please', 'Says Please', 'Say please to Claude.', 'please', 10, 100,
    (n) => `Said please ${times(n, 'time', 'times')}`),
  badge('marathon-talker', 'Marathon Talker', 'Talk until Claude’s memory fills up.', 'autoCompactions', 2, 10,
    (n) => `Filled Claude’s memory ${times(n, 'time', 'times')}`),
  badge('3am-club', '3am Club', 'Commit between 3 and 4am.', 'threeAmCommits', 1, 1,
    (n) => `${times(n, 'commit', 'commits')} between 3 and 4am`),
  badge('friday-shipper', 'Friday Shipper', 'Ship on Friday evenings.', 'fridayEveningCommits', 3, 10,
    (n) => `${fmt(n)} commits on Friday evenings`),
  badge('polyglot', 'Polyglot', 'Write in several languages in one week.', 'mostLanguagesInOneWeek', 3, 5,
    (n) => `${fmt(n)} languages in one week`),
  badge('giant-commit', 'Giant Commit', 'Change a lot of files in one commit.', 'mostFilesInCommit', 20, 50,
    (n) => `Changed ${fmt(n)} files in one commit`),
  badge('skill-collector', 'Skill Collector', 'Use several Claude Code skills.', 'skillCount', 2, 5,
    (n) => `Used ${fmt(n)} Claude Code skills`),
  badge('commit-storyteller', 'Commit Storyteller', 'Write a long commit message.', 'longestCommitMessage', 120, 201,
    (n) => `Wrote a ${fmt(n)}-character commit message`),
];

const hourText = (h) => `${h % 12 || 12}${h < 12 ? 'am' : 'pm'}`;

/** Numbers everyone has. They only fill the card when there are fewer than three real badges. */
export const EVERYDAY = [
  { id: 'showed-up', name: 'Showed Up', key: 'activeDays', proof: (n) => `Coded with Claude on ${times(n, 'day', 'days')}` },
  { id: 'shipped-it', name: 'Shipped It', key: 'commits', proof: (n, extra) => `${times(n, 'commit', 'commits')}${extra.basisKind === 'claude' ? ' made with Claude' : ''}` },
  { id: 'peak-hours', name: 'Peak Hours', key: 'peakHour', proof: (h) => `Most active at ${hourText(h)}` },
  { id: 'in-conversation', name: 'In Conversation', key: 'prompts', proof: (n) => `Sent Claude ${times(n, 'prompt', 'prompts')}` },
  { id: 'grateful', name: 'Grateful', key: 'thanks', proof: (n) => `Thanked Claude ${times(n, 'time', 'times')}` },
];

/** The most badges the story card has room for. */
export const CARD_BADGES = 3;

/**
 * metrics: the numbers from buildMetrics. extra: { peakHour, basisKind } from the rest of the stats.
 * Returns the earned badges strongest first, the everyday ones, and hints for the rest.
 */
export function buildAchievements(metrics, extra = {}) {
  const values = { ...metrics, skillCount: metrics.skills?.length, peakHour: extra.peakHour };
  const unlocked = [];
  const locked = [];
  ACHIEVEMENTS.forEach(({ id, name, hint, key, start, top, proof }, order) => {
    const value = values[key];
    // An unmeasured value is undefined, which never earns anything.
    if (value >= start) unlocked.push({ id, name, proof: proof(value), value, strength: Math.min(1, value / top), order });
    else locked.push({ id, hint });
  });
  unlocked.sort((a, b) => b.strength - a.strength || a.order - b.order);

  const everyday = EVERYDAY
    .filter(({ key }) => key === 'peakHour' ? Number.isInteger(values.peakHour) : values[key] > 0)
    .map(({ id, name, key, proof }) => ({ id, name, proof: proof(values[key], extra), value: values[key] }));

  return {
    total: ACHIEVEMENTS.length,
    unlocked: unlocked.map(({ order, ...rest }) => rest),
    everyday,
    locked,
  };
}

/** Every badge the person can put on the card: earned ones first, then everyday ones. */
export const allBadges = (achievements) => [...(achievements?.unlocked ?? []), ...(achievements?.everyday ?? [])];

/** The card's badges before the person chooses: the strongest, topped up with everyday ones. */
export const defaultBadgeIds = (achievements) => allBadges(achievements).slice(0, CARD_BADGES).map((b) => b.id);

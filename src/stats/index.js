import { buildAchievements } from './achievements.js';
import { pickArchetype, ROOKIE } from './archetypes.js';
import { buildBill } from './bill.js';
import { chooseBasis, frame, quietMonths, range } from './coverage.js';
import { nameKey } from '../../web/safety.js';
import { clockTime, dayKey, hourLabel, shortDate } from './dates.js';
import { buildMetrics, languageTotals } from './metrics.js';
import { biggestDay, folderName, nextYear, saga } from './moments.js';

const RELATIONSHIP = ['prompts', 'corrections', 'absolutelyRight', 'please', 'thanks', 'interrupts'];

function shareMessage(share) {
  if (share < 0.1) return 'Mostly you. I was the occasional second opinion.';
  return share <= 0.5 ? 'A real tag team.' : 'My name is on more of this than not.';
}

/** The 7 × 24 grid, Monday first. */
function buildClock(events) {
  if (!events.length) return null;
  const grid = Array.from({ length: 7 }, () => Array(24).fill(0));
  const hours = Array(24).fill(0);
  for (const { time } of events) {
    const date = new Date(time);
    grid[(date.getDay() + 6) % 7][date.getHours()] += 1;
    hours[date.getHours()] += 1;
  }
  const peakHour = hours.indexOf(Math.max(...hours));
  const late = hours.slice(0, 5).reduce((a, b) => a + b, 0);
  return { grid, peakHour, label: `You're ${[8, 11].includes(peakHour % 12) ? 'an' : 'a'} ${hourLabel(peakHour)} person.`, afterMidnightShare: late / events.length };
}

/**
 * What the opening file shows: how busy each day was (counted the same way as active days)
 * and the first prompt of the year. The prompt stays on this machine, like the saga's.
 */
function buildFile(year, { prompts, sessions, basis }, sessionCount) {
  const counts = {};
  for (const time of [...basis.map((c) => c.time), ...prompts.map((p) => p.time), ...sessions.map((s) => s.start)]) {
    const key = dayKey(time);
    if (key.startsWith(`${year}-`)) counts[key] = (counts[key] ?? 0) + 1;
  }
  const first = prompts.reduce((best, p) => (!best || p.time < best.time ? p : best), null);
  const text = first ? first.text.replace(/\s+/g, ' ').trim() : '';
  return {
    days: Object.fromEntries(Object.entries(counts).sort(([a], [b]) => (a < b ? -1 : 1))),
    ...(sessionCount === undefined ? {} : { sessions: sessionCount }),
    firstPrompt: first
      ? { label: shortDate(first.time), time: clockTime(first.time), text: text.length > 160 ? `${text.slice(0, 160)}…` : text }
      : null,
  };
}

/** Repositories are ranked by the commits the git slides use. */
function buildStack(basis, commits, repos) {
  const names = new Map(repos.map((r) => [r.id, r.name]));
  const counts = new Map();
  for (const commit of basis) counts.set(commit.repo, (counts.get(commit.repo) ?? 0) + 1);
  return {
    languages: languageTotals(basis).slice(0, 5),
    repos: counts.size,
    topRepos: [...counts]
      .sort((a, b) => b[1] - a[1] || a[0] - b[0])
      .slice(0, 3)
      .map(([id]) => {
        const yours = commits.filter((c) => c.repo === id);
        return {
          name: names.get(id) ?? null,
          yours: yours.length,
          withClaude: yours.filter((c) => c.tagged).length,
        };
      }),
  };
}

/** Turns what the scanners found into every number the deck and card show. */
export function buildStats(claude, git, { year }) {
  const start = new Date(year, 0, 1).getTime();
  const end = new Date(year + 1, 0, 1).getTime();
  const inYear = (time) => time >= start && time < end;
  const within = (items) => items.filter((item) => inYear(item.time ?? item.start));

  const prompts = within(claude.prompts);
  const sessions = within(claude.sessions);
  const sessionIds = new Set(sessions.map((s) => s.id));
  const toolUses = within(claude.toolUses);
  const commits = within(git.commits);
  const { basis, kind, label } = chooseBasis(commits, toolUses);
  const firstSession = Date.parse(claude.statsCache?.firstSessionDate);

  const metrics = buildMetrics({
    prompts,
    sessions,
    toolUses,
    commits,
    basis,
    replies: within(claude.replies),
    interrupts: within(claude.interrupts),
    compactions: within(claude.compactions),
    subagentsBySession: Object.fromEntries(
      Object.entries(claude.subagentsBySession).filter(([id]) => sessionIds.has(id)),
    ),
    firstSessionTime: inYear(firstSession) ? firstSession : undefined,
  });

  const sessionTimes = sessions.flatMap((s) => [s.start, s.end]);
  const sources = {
    history: range(prompts.filter((p) => p.inHistory).map((p) => p.time)),
    sessions: range(sessionTimes),
    git: range(commits.map((c) => c.time)),
  };
  const allTimes = [...prompts, ...commits].map((e) => e.time).concat(sessionTimes);
  const overall = range(allTimes);
  const sessionCount = new Set([...sessionIds, ...prompts.map((p) => p.sessionId)]).size;
  const { deck, line } = frame({ sessionCount, commits, git: sources.git, overall, basisKind: kind });

  const stats = {
    year,
    deck,
    coverage: { overall, sources, framing: line, quietMonths: quietMonths(allTimes), machine: 'This machine only.' },
    basis: kind ? { kind, label } : null,
    totals: { activeDays: metrics.activeDays },
    archetype: deck === 'rookie' ? { ...ROOKIE, hint: null, evidence: [], qualified: [] } : pickArchetype(metrics),
    achievements: null,
    moments: { day: biggestDay(basis), saga: saga(prompts, sessions, basis) },
    nextYear: nextYear(prompts, metrics),
    file: buildFile(year, { prompts, sessions, basis }, metrics.sessions),
  };

  if (commits.length) {
    Object.assign(stats.totals, { lines: metrics.lines, commits: metrics.commits });
    const withClaude = commits.filter((c) => c.tagged).length;
    const share = withClaude / commits.length;
    stats.headline = {
      commits: commits.length,
      withClaude,
      share,
      message: shareMessage(share),
      lines: metrics.lines,
      repos: new Set(commits.map((c) => c.repo)).size,
    };
    stats.stack = buildStack(basis, commits, git.repos);
  } else if (metrics.sessions !== undefined) {
    stats.headline = {
      sessions: metrics.sessions,
      activeHours: Math.round(metrics.activeHours * 10) / 10,
      filesEdited: metrics.filesEdited,
    };
  } else if (metrics.prompts !== undefined) {
    stats.headline = { prompts: metrics.prompts, activeDays: metrics.activeDays };
  }

  const clock = buildClock([...basis, ...prompts]);
  if (clock) stats.clock = clock;
  stats.achievements = buildAchievements(metrics, { peakHour: clock?.peakHour, basisKind: kind });

  if (metrics.sessions !== undefined) {
    stats.toolbox = {
      filesEdited: metrics.filesEdited,
      commandsRun: metrics.commandsRun,
      filesRead: metrics.filesRead,
      subagentRuns: metrics.subagentRuns,
      topSkills: metrics.skills.slice(0, 3),
      topMcpServers: metrics.mcpServers.slice(0, 3),
    };
  }

  const relationship = RELATIONSHIP.filter((key) => metrics[key] !== undefined);
  if (relationship.length) stats.relationship = Object.fromEntries(relationship.map((key) => [key, metrics[key]]));

  const bill = buildBill(within(claude.usage));
  if (bill) stats.bill = bill;

  // The product's own name is public, so it is never on the list of names to hide.
  const names = [...git.privateNames, ...claude.projects.map(folderName).filter(Boolean)].filter((name) => nameKey(name) !== 'claudify wrapped');
  stats.privateNames = [...new Set(names)].sort();
  return stats;
}

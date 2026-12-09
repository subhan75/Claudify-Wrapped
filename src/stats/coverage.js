// What the product can honestly say it remembers, and how it frames thin data.

import { monthName, shortDate } from './dates.js';

const MIN_TAGGED = 20; // below this, the git slides use all the user's commits
const DAY_MS = 24 * 60 * 60 * 1000;

export function range(times) {
  if (!times.length) return null;
  let from = Infinity;
  let to = -Infinity;
  for (const time of times) {
    from = Math.min(from, time);
    to = Math.max(to, time);
  }
  return { from, to, label: `${shortDate(from)} – ${shortDate(to)}`, days: Math.floor((to - from) / DAY_MS) + 1 };
}

/** Which commits the git slides use, and why. */
export function chooseBasis(commits, toolUses) {
  if (!commits.length) return { basis: [], kind: null, label: null };
  const tagged = commits.filter((c) => c.tagged);
  if (tagged.length >= MIN_TAGGED) return { basis: tagged, kind: 'claude', label: 'commits made with Claude' };
  const trailerOff = tagged.length === 0 && toolUses.some((u) => u.runsGitCommit);
  return {
    basis: commits,
    kind: trailerOff ? 'trailer-off' : 'all',
    label: trailerOff ? 'all commits in repos we worked on together' : 'all your commits',
  };
}

/** Whole months with nothing at all, between the first and last thing found. */
export function quietMonths(times) {
  const seen = new Set(times.map((t) => new Date(t).getMonth()));
  const quiet = [];
  for (let month = Math.min(...seen); month <= Math.max(...seen); month += 1) {
    if (!seen.has(month)) quiet.push(monthName(month));
  }
  return quiet;
}

export function frame({ sessionCount, commits, git, overall, basisKind }) {
  if (sessionCount < 5 && !commits.length) {
    return {
      deck: 'rookie',
      line: overall ? `You're early. Here's your first ${overall.days} days.` : "You're early. Nothing to show yet.",
    };
  }
  if (!commits.length) {
    return { deck: 'sessions-only', line: `I only remember ${overall.days} days. Here's what that looks like.` };
  }
  if (basisKind === 'trailer-off') return { deck: 'full', line: 'Counting all commits in repos we worked on together.' };
  if (new Date(overall.from).getMonth() === 0) return { deck: 'full', line: 'I remember your whole year.' };
  if (basisKind === 'claude' && git.from === overall.from) {
    return { deck: 'full', line: `Your Wrapped starts ${shortDate(git.from)}, the day we first shipped together.` };
  }
  return { deck: 'full', line: `Your Wrapped starts ${shortDate(overall.from)}.` };
}

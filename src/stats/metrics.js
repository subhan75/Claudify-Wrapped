// Every measurement the rules and slides are built from. A value that cannot be
// measured from the available sources is left out (undefined), never zero.

import { dayKey, longestStreak, weekKey } from './dates.js';
import { countAbsolutelyRight, countPlease, countThanks, isBugReport, isCorrection } from './phrases.js';

const EDIT_TOOLS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit']);
const COMMAND_TOOLS = new Set(['Bash', 'PowerShell']);
const SEARCH_TOOLS = new Set(['Grep', 'Glob']);

// Fixed-date holidays only; movable and regional ones are not guessed.
const HOLIDAYS = new Set(['1-1', '12-24', '12-25', '12-31']);

// A language counts once there are enough lines to be more than a stray file.
const MIN_LANGUAGE_LINES = 50;

const sum = (items, pick) => items.reduce((total, item) => total + pick(item), 0);
const most = (items, pick) => items.reduce((best, item) => Math.max(best, pick(item)), 0);
const share = (items, test) => (items.length ? items.filter(test).length / items.length : undefined);
const ratio = (a, b) => (b ? a / b : undefined);

const isWeekend = (time) => [0, 6].includes(new Date(time).getDay());
const isNight = (time) => {
  const hour = new Date(time).getHours();
  return hour >= 22 || hour < 4;
};
const isHoliday = (time) => {
  const date = new Date(time);
  return HOLIDAYS.has(`${date.getMonth() + 1}-${date.getDate()}`);
};
const isFridayEvening = (time) => {
  const date = new Date(time);
  return date.getDay() === 5 && date.getHours() >= 17;
};

/** Counts occurrences, largest first, ties in name order. */
export function tally(values) {
  const counts = new Map();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return [...counts]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || (a.name < b.name ? -1 : 1));
}

/** Lines added per language, largest first. */
export function languageTotals(commits) {
  const totals = {};
  for (const commit of commits) {
    for (const [language, lines] of Object.entries(commit.languages)) {
      totals[language] = (totals[language] ?? 0) + lines;
    }
  }
  return Object.entries(totals)
    .map(([name, lines]) => ({ name, lines }))
    .sort((a, b) => b.lines - a.lines || (a.name < b.name ? -1 : 1));
}

function median(values) {
  if (!values.length) return undefined;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

/** Sessions that reported a bug and edited the same file, followed by a "fix" commit. */
function comebackRounds({ prompts, toolUses, commits }) {
  const reported = new Map();
  for (const prompt of prompts) {
    if (isBugReport(prompt.text)) reported.set(prompt.sessionId, prompt.time);
  }
  const files = new Map();
  for (const use of toolUses) {
    if (!EDIT_TOOLS.has(use.name) || !use.file || !reported.has(use.sessionId)) continue;
    if (!files.has(use.file)) files.set(use.file, new Set());
    files.get(use.file).add(use.sessionId);
  }
  let best = 0;
  for (const sessions of files.values()) {
    const last = most([...sessions], (id) => reported.get(id));
    if (commits.some((c) => c.time >= last && /\bfix/i.test(c.subject))) best = Math.max(best, sessions.size);
  }
  return best;
}

function promptMetrics(prompts) {
  const corrections = prompts.filter((p) => isCorrection(p.text)).length;
  return {
    prompts: prompts.length,
    corrections,
    correctionRate: corrections / prompts.length,
    correctionsPerSession: corrections / new Set(prompts.map((p) => p.sessionId)).size,
    please: sum(prompts, (p) => countPlease(p.text)),
    thanks: sum(prompts, (p) => countThanks(p.text)),
  };
}

function sessionMetrics(data) {
  const { sessions, toolUses, basis } = data;
  const edits = toolUses.filter((u) => EDIT_TOOLS.has(u.name));
  const reads = toolUses.filter((u) => u.name === 'Read');
  const searches = toolUses.filter((u) => SEARCH_TOOLS.has(u.name));
  const distinct = (uses) => new Set(uses.map((u) => u.file).filter(Boolean)).size;
  const subagents = Object.values(data.subagentsBySession);
  const activeHours = sum(sessions, (s) => s.activeMs) / 3_600_000;
  return {
    sessions: sessions.length,
    activeHours,
    averageSessionHours: activeHours / sessions.length,
    medianSessionMinutes: median(sessions.map((s) => s.activeMs / 60_000)),
    absolutelyRight: sum(data.replies, (r) => countAbsolutelyRight(r.text)),
    interrupts: data.interrupts.length,
    autoCompactions: data.compactions.filter((c) => c.trigger !== 'manual').length,
    subagentRuns: sum(subagents, (n) => n),
    subagentsPerSession: sum(subagents, (n) => n) / sessions.length,
    mostSubagentsInOneSession: most(subagents, (n) => n),
    skills: tally(toolUses.map((u) => u.skill).filter(Boolean)),
    mcpServers: tally(toolUses.filter((u) => u.name.startsWith('mcp__')).map((u) => u.name.split('__')[1])),
    planModeUses: toolUses.filter((u) => u.name === 'ExitPlanMode').length,
    editCalls: edits.length,
    filesEdited: distinct(edits),
    filesRead: distinct(reads),
    commandsRun: toolUses.filter((u) => COMMAND_TOOLS.has(u.name)).length,
    lookups: reads.length + searches.length,
    readsPerEdit: ratio(reads.length, edits.length),
    lookupsPerEdit: ratio(reads.length + searches.length, edits.length),
    editsPerFile: ratio(edits.length, distinct(edits)),
    outputPerSession: (distinct(edits) + basis.length) / sessions.length,
    comebackRounds: comebackRounds(data),
  };
}

function commitMetrics(basis) {
  const weeks = new Map();
  for (const commit of basis) {
    const week = weekKey(commit.time);
    if (!weeks.has(week)) weeks.set(week, new Set());
    for (const language of Object.keys(commit.languages)) weeks.get(week).add(language);
  }
  return {
    commits: basis.length,
    lines: sum(basis, (c) => c.added),
    repos: new Set(basis.map((c) => c.repo)).size,
    commitsPerActiveDay: basis.length / new Set(basis.map((c) => dayKey(c.time))).size,
    languages: languageTotals(basis).filter((l) => l.lines >= MIN_LANGUAGE_LINES).length,
    mostLanguagesInOneWeek: most([...weeks.values()], (set) => set.size),
    threeAmCommits: basis.filter((c) => new Date(c.time).getHours() === 3).length,
    fridayEveningCommits: basis.filter((c) => isFridayEvening(c.time)).length,
    mostFilesInCommit: most(basis, (c) => c.filesChanged),
    biggestCleanup: most(basis, (c) => c.deleted - c.added),
    holidayCommits: basis.filter((c) => isHoliday(c.time)).length,
    longestCommitMessage: most(basis, (c) => c.messageLength),
  };
}

/**
 * data: { prompts, sessions, replies, toolUses, interrupts, compactions,
 *         subagentsBySession, commits (all own), basis (commits on the slides),
 *         firstSessionTime }
 */
export function buildMetrics(data) {
  const { prompts, sessions, basis } = data;
  const events = [...basis, ...prompts];
  const days = [...events.map((e) => e.time), ...sessions.map((s) => s.start)].map(dayKey);
  return {
    events: events.length,
    activeDays: new Set(days).size,
    streak: longestStreak(days),
    nightShare: share(events, (e) => isNight(e.time)),
    weekendShare: share(events, (e) => isWeekend(e.time)),
    ...(prompts.length ? promptMetrics(prompts) : {}),
    ...(sessions.length ? sessionMetrics(data) : {}),
    ...(basis.length ? commitMetrics(basis) : {}),
    ...(data.firstSessionTime === undefined ? {} : { firstSessionInWindow: data.firstSessionTime }),
  };
}

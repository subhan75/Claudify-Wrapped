// Real moments for Claude to write about. They hold prompt text and project
// names, so they stay on this machine and are scrubbed before any share output.

import { clockTime, dayKey, shortDate } from './dates.js';
import { tally } from './metrics.js';
import { isCorrection } from './phrases.js';

// Splits Windows and macOS paths the same way on either system.
export const folderName = (dir) => String(dir ?? '').split(/[/\\]/).filter(Boolean).pop() ?? null;

const clip = (text, length = 200) => (text.length > length ? `${text.slice(0, length)}…` : text);

/** The day with the most commits; ties go to more lines, then the earlier day. */
export function biggestDay(commits) {
  const days = new Map();
  for (const commit of commits) {
    const key = dayKey(commit.time);
    if (!days.has(key)) days.set(key, []);
    days.get(key).push(commit);
  }
  const lines = (list) => list.reduce((n, c) => n + c.added, 0);
  const best = [...days].sort(
    (a, b) => b[1].length - a[1].length || lines(b[1]) - lines(a[1]) || (a[0] < b[0] ? -1 : 1),
  )[0];
  if (!best) return null;
  const list = [...best[1]].sort((a, b) => a.time - b.time);
  return {
    date: best[0],
    label: shortDate(list[0].time),
    commits: list.length,
    lines: lines(list),
    started: clockTime(list[0].time),
    stopped: clockTime(list.at(-1).time),
    subjects: list.slice(0, 8).map((c) => clip(c.subject, 100)),
  };
}

/** The session with the most back-and-forth, or the day with the most fixes. */
export function saga(prompts, sessions, commits) {
  const bySession = new Map();
  for (const prompt of prompts) {
    if (!bySession.has(prompt.sessionId)) bySession.set(prompt.sessionId, []);
    bySession.get(prompt.sessionId).push(prompt);
  }
  const hoursBySession = new Map(sessions.map((s) => [s.id, s.activeMs / 3_600_000]));
  const threads = [...bySession]
    .filter(([, list]) => list.length >= 3)
    .map(([id, list]) => {
      const corrections = list.filter((p) => isCorrection(p.text));
      const hours = hoursBySession.get(id);
      return { list, corrections, hours, score: corrections.length * 3 + list.length + (hours ?? 0) * 2 };
    })
    .sort((a, b) => b.score - a.score || a.list[0].time - b.list[0].time);

  if (threads.length) {
    const { list, corrections, hours } = threads[0];
    return {
      kind: 'session',
      date: dayKey(list[0].time),
      label: shortDate(list[0].time),
      project: folderName(list[0].project),
      prompts: list.length,
      corrections: corrections.length,
      ...(hours === undefined ? {} : { hours: Math.round(hours * 10) / 10 }),
      opening: clip(list[0].text),
      pushback: corrections.slice(0, 3).map((p) => clip(p.text, 120)),
    };
  }

  const day = biggestDay(commits.filter((c) => /\bfix/i.test(c.subject)));
  if (!day) return null;
  return { kind: 'commits', date: day.date, label: day.label, commits: day.commits, subjects: day.subjects };
}

/** Material for "Your 2027": habits worth turning into something. */
export function nextYear(prompts, metrics) {
  const repeatedPrompts = tally(
    prompts
      .map((p) => p.text.toLowerCase().replace(/\s+/g, ' ').trim())
      .filter((text) => text.length >= 12 && text.length <= 200),
  )
    .filter((item) => item.count >= 3)
    .slice(0, 3)
    .map(({ name, count }) => ({ prompt: name, count }));

  const unusedFeatures = [];
  if (metrics.sessions !== undefined) {
    if (!metrics.subagentRuns) unusedFeatures.push('subagents');
    if (!metrics.skills.length) unusedFeatures.push('skills');
    if (!metrics.mcpServers.length) unusedFeatures.push('MCP servers');
    if (!metrics.planModeUses) unusedFeatures.push('plan mode');
  }
  return { repeatedPrompts, unusedFeatures };
}

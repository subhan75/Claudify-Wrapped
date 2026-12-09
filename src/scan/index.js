import fs from 'node:fs';
import path from 'node:path';
import { readHistory } from './history.js';
import { readJson } from './jsonl.js';
import { mergePrompts } from './merge-prompts.js';
import { buildSessions } from './sessions.js';
import { readTranscripts } from './transcripts.js';

/** Oldest and newest timestamp, or null when the source has nothing. */
function coverage(times) {
  let from = Infinity;
  let to = -Infinity;
  for (const time of times) {
    if (!Number.isFinite(time)) continue;
    from = Math.min(from, time);
    to = Math.max(to, time);
  }
  return from === Infinity ? null : { from, to };
}

function uniquePaths(paths) {
  const found = new Map();
  for (const item of paths) {
    if (!item) continue;
    const key = process.platform === 'win32' ? item.toLowerCase() : item;
    if (!found.has(key)) found.set(key, item);
  }
  return [...found.values()].sort();
}

/** Reads everything Claude Code keeps locally. Read-only: nothing is written. */
export async function scanClaudeData(configDir) {
  const problems = { malformedLines: 0, unreadableFiles: 0 };
  const history = await readHistory(configDir, problems);
  const transcripts = await readTranscripts(configDir, problems);
  const statsFile = path.join(configDir, 'stats-cache.json');
  const stats = fs.existsSync(statsFile) ? readJson(statsFile, problems) : null;

  const all = mergePrompts(history, transcripts.prompts);
  const statsDays = Array.isArray(stats?.dailyActivity) ? stats.dailyActivity : [];

  return {
    prompts: all.filter((record) => record.kind === 'prompt'),
    commands: all.filter((record) => record.kind === 'command'),
    sessions: buildSessions(transcripts.activity),
    replies: transcripts.replies,
    toolUses: transcripts.toolUses,
    usage: transcripts.usage,
    interrupts: transcripts.interrupts,
    compactions: transcripts.compactions,
    subagentRuns: transcripts.subagentRuns,
    subagentsBySession: transcripts.subagentsBySession,
    statsCache: stats,
    projects: uniquePaths([...history, ...transcripts.activity].map((record) => record.project)),
    coverage: {
      history: coverage(history.map((record) => record.time)),
      transcripts: coverage(transcripts.activity.map((record) => record.time)),
      statsCache: coverage(statsDays.map((day) => Date.parse(day?.date))),
    },
    problems,
  };
}

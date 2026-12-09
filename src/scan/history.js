import path from 'node:path';
import { readJsonl } from './jsonl.js';
import { cleanPrompt } from './prompt-text.js';

/** Prompts from history.jsonl, which Claude Code keeps until the user deletes it. */
export async function readHistory(configDir, problems) {
  const records = [];
  await readJsonl(path.join(configDir, 'history.jsonl'), problems, (entry) => {
    const time = Number(entry.timestamp);
    if (!Number.isFinite(time) || time <= 0 || typeof entry.display !== 'string') return;
    const { text, hasPaste } = cleanPrompt(entry.display);
    if (!text && !hasPaste) return;
    records.push({
      time,
      sessionId: entry.sessionId ?? null,
      project: entry.project ?? null,
      kind: text.startsWith('/') ? 'command' : 'prompt',
      text,
      hasPaste,
    });
  });
  return records;
}

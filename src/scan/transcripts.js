import fs from 'node:fs';
import path from 'node:path';
import { readJsonl } from './jsonl.js';
import { cleanPrompt, INTERRUPT_PREFIX, slashCommand } from './prompt-text.js';

function list(dir, problems) {
  try {
    return fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1));
  } catch (error) {
    if (error.code !== 'ENOENT') problems.unreadableFiles += 1;
    return [];
  }
}

/** Session files (projects/<p>/<s>.jsonl) and subagent files (projects/<p>/<s>/subagents/**). */
export function findTranscripts(configDir, problems) {
  const sessions = [];
  const subagents = [];
  const walk = (dir) => {
    for (const item of list(dir, problems)) {
      const full = path.join(dir, item.name);
      if (item.isDirectory()) walk(full);
      else if (item.name.endsWith('.jsonl')) subagents.push(full);
    }
  };
  const root = path.join(configDir, 'projects');
  // The project folder names are treated as opaque; real paths come from "cwd".
  for (const project of list(root, problems).filter((item) => item.isDirectory())) {
    const projectDir = path.join(root, project.name);
    for (const item of list(projectDir, problems)) {
      const full = path.join(projectDir, item.name);
      if (item.isDirectory()) walk(path.join(full, 'subagents'));
      else if (item.name.endsWith('.jsonl')) sessions.push(full);
    }
  }
  return { sessions, subagents };
}

/** Subagent files per parent session: projects/<p>/<session>/subagents/... */
function countByParent(files) {
  const counts = {};
  for (const file of files) {
    const parts = file.split(path.sep);
    const session = parts[parts.lastIndexOf('subagents') - 1];
    counts[session] = (counts[session] ?? 0) + 1;
  }
  return counts;
}

function textsOf(content) {
  if (typeof content === 'string') return [content];
  if (!Array.isArray(content)) return [];
  return content.filter((part) => part?.type === 'text').map((part) => String(part.text ?? ''));
}

function readUserEntry(entry, base, data) {
  if (entry.isMeta || entry.isCompactSummary || base.sidechain || entry.toolUseResult !== undefined) return;
  const content = entry.message?.content;
  if (Array.isArray(content) && content.some((part) => part?.type === 'tool_result')) return;

  const raw = textsOf(content).join('\n');
  if (raw.startsWith(INTERRUPT_PREFIX)) {
    data.interrupts.push(base);
    return;
  }
  // Newer versions say who wrote the entry; older ones have no "origin" at all.
  const origin = entry.origin?.kind ?? entry.origin;
  if (origin && origin !== 'human') return;

  const command = slashCommand(raw);
  if (command) {
    data.prompts.push({ ...base, kind: 'command', text: command, hasPaste: false });
    return;
  }
  const { text, hasPaste } = cleanPrompt(raw);
  const hasImage = Array.isArray(content) && content.some((part) => part?.type === 'image');
  if (!text && !hasPaste && !hasImage) return;
  data.prompts.push({ ...base, kind: 'prompt', text, hasPaste: hasPaste || hasImage });
}

function readAssistantEntry(entry, base, data, seen) {
  const message = entry.message;
  if (!message || message.model === '<synthetic>') return;

  // One reply is written as several lines that repeat the same usage figures.
  const messageId = message.id ?? entry.requestId ?? entry.uuid;
  if (message.usage && !seen.messages.has(messageId)) {
    seen.messages.add(messageId);
    data.usage.push({
      ...base,
      model: message.model ?? null,
      input: message.usage.input_tokens ?? 0,
      output: message.usage.output_tokens ?? 0,
      cacheWrite: message.usage.cache_creation_input_tokens ?? 0,
      // The 1-hour part of cacheWrite is priced higher than the 5-minute part.
      cacheWrite1h: message.usage.cache_creation?.ephemeral_1h_input_tokens ?? 0,
      speed: message.usage.speed ?? null,
      cacheRead: message.usage.cache_read_input_tokens ?? 0,
    });
  }

  for (const part of Array.isArray(message.content) ? message.content : []) {
    if (part?.type === 'text' && part.text) {
      data.replies.push({ ...base, text: String(part.text) });
    } else if (part?.type === 'tool_use') {
      if (part.id && seen.tools.has(part.id)) continue;
      seen.tools.add(part.id);
      const input = part.input ?? {};
      const file = input.file_path ?? input.notebook_path;
      data.toolUses.push({
        ...base,
        name: String(part.name),
        file: typeof file === 'string' ? file : null,
        skill: part.name === 'Skill' && typeof input.skill === 'string' ? input.skill : null,
        // Kept to notice commits made without a co-author trailer.
        runsGitCommit: typeof input.command === 'string' && /\bgit\b[^\n;&|]*\bcommit\b/.test(input.command),
      });
    }
  }
}

export async function readTranscripts(configDir, problems) {
  const files = findTranscripts(configDir, problems);
  const data = {
    prompts: [],
    replies: [],
    toolUses: [],
    usage: [],
    interrupts: [],
    compactions: [],
    activity: [],
    subagentRuns: files.subagents.length,
    subagentsBySession: countByParent(files.subagents),
  };
  // Resumed and forked sessions copy earlier entries, so ids are remembered across files.
  const seen = { entries: new Set(), messages: new Set(), tools: new Set() };

  for (const file of [...files.sessions, ...files.subagents]) {
    await readJsonl(file, problems, (entry) => {
      const time = Date.parse(entry.timestamp);
      if (!Number.isFinite(time)) return;
      const isCompaction = entry.type === 'system' && entry.subtype === 'compact_boundary';
      if (entry.type !== 'user' && entry.type !== 'assistant' && !isCompaction) return;
      if (entry.uuid) {
        if (seen.entries.has(entry.uuid)) return;
        seen.entries.add(entry.uuid);
      }
      const base = {
        time,
        sessionId: entry.sessionId ?? path.basename(file, '.jsonl'),
        project: entry.cwd ?? null,
        entrypoint: entry.entrypoint ?? null,
        sidechain: entry.isSidechain === true,
      };
      if (isCompaction) {
        data.compactions.push({ ...base, trigger: entry.compactMetadata?.trigger ?? null });
        return;
      }
      data.activity.push(base);
      if (entry.type === 'user') readUserEntry(entry, base, data);
      else readAssistantEntry(entry, base, data, seen);
    });
  }
  return data;
}

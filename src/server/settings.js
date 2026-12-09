// The one place this product ever writes to Claude Code's own settings, and only when the
// person says yes in the page: it raises "cleanupPeriodDays" so session transcripts are kept
// long enough for next year's review. Every other setting is left exactly as it was.

import fs from 'node:fs';
import path from 'node:path';
import { writeAtomic } from '../atomic.js';

export const TARGET_DAYS = 400;
export const DEFAULT_DAYS = 30; // what Claude Code uses when the setting is absent
const KEY = 'cleanupPeriodDays';

const withoutBom = (text) => (text.charCodeAt(0) === 0xfeff ? text.slice(1) : text);

/** What the setting is now, or why it cannot be changed safely. Only reads. */
export function readRetention(configDir) {
  const file = path.join(configDir, 'settings.json');
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return { file, exists: false, current: DEFAULT_DAYS, explicit: false, target: TARGET_DAYS };
    return { file, exists: true, problem: 'unreadable', target: TARGET_DAYS };
  }
  let data;
  try {
    data = JSON.parse(withoutBom(text));
  } catch {
    return { file, exists: true, problem: 'invalid-json', target: TARGET_DAYS };
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return { file, exists: true, problem: 'not-an-object', target: TARGET_DAYS };
  const value = data[KEY];
  if (value === undefined) return { file, exists: true, current: DEFAULT_DAYS, explicit: false, target: TARGET_DAYS };
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return { file, exists: true, problem: 'unexpected-value', target: TARGET_DAYS };
  return { file, exists: true, current: value, explicit: true, target: TARGET_DAYS };
}

/**
 * Finds where the top-level properties of a (valid) JSON object sit in the text, so one of them can be
 * changed without disturbing any other character.
 */
function scanTopLevel(text) {
  const props = new Map();
  const skipSpace = (i) => {
    while (i < text.length && /\s/.test(text[i])) i += 1;
    return i;
  };
  const endOfString = (i) => {
    i += 1;
    while (text[i] !== '"') i += text[i] === '\\' ? 2 : 1;
    return i + 1;
  };
  const endOfValue = (i) => {
    if (text[i] === '"') return endOfString(i);
    if (text[i] === '{' || text[i] === '[') {
      let depth = 0;
      for (; i < text.length; i += 1) {
        if (text[i] === '"') i = endOfString(i) - 1;
        else if (text[i] === '{' || text[i] === '[') depth += 1;
        else if (text[i] === '}' || text[i] === ']') {
          depth -= 1;
          if (depth === 0) return i + 1;
        }
      }
    }
    while (i < text.length && !/[\s,}\]]/.test(text[i])) i += 1;
    return i;
  };

  const open = skipSpace(0);
  let i = skipSpace(open + 1);
  let lastEnd = open + 1;
  let firstKey = null;
  while (text[i] !== '}') {
    const nameEnd = endOfString(i);
    const name = JSON.parse(text.slice(i, nameEnd));
    firstKey ??= i;
    const valueStart = skipSpace(skipSpace(nameEnd) + 1);
    const valueEnd = endOfValue(valueStart);
    props.set(name, [valueStart, valueEnd]);
    lastEnd = valueEnd;
    i = skipSpace(valueEnd);
    if (text[i] === ',') i = skipSpace(i + 1);
  }
  return { props, open, close: i, lastEnd, firstKey };
}

/** The text with cleanupPeriodDays set, and every other character exactly as it was. */
function withRetention(text) {
  const { props, open, close, lastEnd, firstKey } = scanTopLevel(text);
  if (props.has(KEY)) {
    const [from, to] = props.get(KEY);
    return text.slice(0, from) + TARGET_DAYS + text.slice(to);
  }
  const newline = text.includes('\r\n') ? '\r\n' : '\n';
  const line = `"${KEY}": ${TARGET_DAYS}`;
  if (props.size === 0) return `${text.slice(0, open + 1)}${newline}  ${line}${newline}${text.slice(close)}`;
  // Same layout as the file: one property per line with its indent, or all on one line.
  const lineStart = text.lastIndexOf('\n', firstKey);
  const sameLineAsBrace = lineStart < open;
  const indent = sameLineAsBrace ? ' ' : `${newline}${text.slice(lineStart + 1, firstKey)}`;
  return `${text.slice(0, lastEnd)},${indent}${line}${text.slice(lastEnd)}`;
}

/**
 * Sets cleanupPeriodDays to 400 and nothing else. A copy of the original goes to backupDir first.
 * Refuses (changing nothing) if the file is not valid JSON or the setting is not a number.
 */
export function applyRetention(configDir, backupDir) {
  const info = readRetention(configDir);
  if (info.problem) return { changed: false, problem: info.problem };
  if (info.current >= TARGET_DAYS) return { changed: false, unchanged: true, current: info.current };

  let output;
  if (info.exists) {
    const original = fs.readFileSync(info.file, 'utf8');
    const bom = original.charCodeAt(0) === 0xfeff ? '\ufeff' : '';
    output = bom + withRetention(withoutBom(original));
    // The first original is kept: a second change must not overwrite the only undo.
    const backup = path.join(backupDir, 'settings.before.json');
    if (!fs.existsSync(backup)) writeAtomic(backup, original);
  } else {
    output = `{\n  "${KEY}": ${TARGET_DAYS}\n}\n`;
  }
  writeAtomic(info.file, output);
  return { changed: true, from: info.current, to: TARGET_DAYS };
}

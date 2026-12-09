import fs from 'node:fs';
import path from 'node:path';
import { writeAtomic } from '../atomic.js';
import { getKey, keysIn, narrationStatus, requiredKeys, setKey } from '../../web/narration.js';
import { checkKey } from './checker.js';
import { templateFor } from './templates.js';

const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));

/**
 * Checks Claude's draft and keeps the lines that pass. Lines kept earlier stay, so a retry only
 * needs to resend what was rejected. With final, anything still missing gets a plain template line.
 * @returns a short report for Claude: what was kept, what to fix, what is still missing.
 */
export function mergeDraft(outDir, draft, { final = false } = {}) {
  const facts = readJson(path.join(outDir, 'facts.json'));
  const guard = readJson(path.join(outDir, 'guard.json'));
  const file = path.join(outDir, 'narration.json');
  const current = fs.existsSync(file) ? readJson(file) : {};
  const templated = new Set(current.templated ?? []);
  delete current.templated;

  const needed = requiredKeys(facts.slots);
  const accepted = [];
  const rejected = [];
  const unknown = [];

  for (const key of keysIn(draft)) {
    if (!needed.includes(key)) {
      unknown.push(key);
      continue;
    }
    const value = getKey(draft, key);
    const reasons = checkKey(key, value, guard);
    if (reasons.length) {
      rejected.push({ key, reasons: reasons.map((r) => `${r.rule}: ${r.detail}${r.in ? ` (in "${r.in}…")` : ''}`) });
    } else {
      setKey(current, key, value);
      templated.delete(key);
      accepted.push(key);
    }
  }

  const missing = needed.filter((key) => getKey(current, key) === undefined);
  const filled = [];
  if (final) {
    for (const key of missing) {
      setKey(current, key, templateFor(key, facts));
      templated.add(key);
      filled.push(key);
    }
  }

  const output = { version: 1, ...current, templated: [...templated].sort() };
  writeAtomic(file, `${JSON.stringify(output, null, 2)}\n`);

  return {
    status: narrationStatus(current, facts.slots),
    accepted,
    rejected,
    missing: final ? [] : missing,
    filledWithTemplates: filled,
    unknownKeys: unknown,
  };
}

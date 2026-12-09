import fs from 'node:fs';
import path from 'node:path';
import { requiredKeys, setKey } from '../../web/narration.js';
import { gramHashes } from '../../src/narrate/checker.js';
import { buildFacts, buildGuard } from '../../src/narrate/facts.js';
import { templateFor } from '../../src/narrate/templates.js';
import { makeHome } from './temp.js';

/** Writes facts.json and guard.json the way "prepare" does, into a throwaway folder. */
export function prepareFolder(t, stats, prompts = []) {
  const outDir = path.join(makeHome(t), 'wrapped');
  fs.mkdirSync(outDir, { recursive: true });
  const facts = buildFacts(stats);
  const guard = buildGuard(stats, facts, prompts);
  fs.writeFileSync(path.join(outDir, 'facts.json'), JSON.stringify(facts));
  fs.writeFileSync(path.join(outDir, 'guard.json'), JSON.stringify(guard));
  return { outDir, facts, guard };
}

/** A complete, valid draft: the plain template for every key, with optional replacements. */
export function fullDraft(facts, replacements = {}) {
  const draft = {};
  for (const key of requiredKeys(facts.slots)) setKey(draft, key, replacements[key] ?? templateFor(key, facts));
  return draft;
}

/** A guard for checker tests. */
export function guardFor({ numbers = [], privateNames = [], prompts = [] } = {}) {
  const grams = new Set();
  for (const prompt of prompts) gramHashes(prompt).forEach((hash) => grams.add(hash));
  return { numbers: numbers.map(String), privateNames, promptGrams: [...grams] };
}

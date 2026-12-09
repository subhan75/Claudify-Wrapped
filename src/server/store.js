import fs from 'node:fs';
import path from 'node:path';
import { narrationStatus } from '../../web/narration.js';

const MAX_PLAN_PRICE = 100_000;

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

/** Settings the user chose in the page. Only known keys are ever read back. */
export function readPrefs(outDir) {
  const saved = readJson(path.join(outDir, 'prefs.json'));
  const price = saved?.planPrice;
  return Number.isFinite(price) && price > 0 && price <= MAX_PLAN_PRICE ? { planPrice: price } : {};
}

/** Validates and saves a change. Returns the new settings, or null if the value is not acceptable. */
export function writePrefs(outDir, change) {
  const price = change?.planPrice;
  if (typeof price !== 'number' || !Number.isFinite(price) || price <= 0 || price > MAX_PLAN_PRICE) return null;
  const next = { ...readPrefs(outDir), planPrice: price };
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, 'prefs.json'), `${JSON.stringify(next)}\n`);
  return next;
}

/**
 * Claude's written lines, once they exist. "status" is pending, partial or ready, so the page can
 * fill in slides as they arrive. Lines meant for Dare mode are never sent to the page.
 */
export function readNarration(outDir) {
  const saved = readJson(path.join(outDir, 'narration.json'));
  const facts = readJson(path.join(outDir, 'facts.json'));
  if (!saved || typeof saved !== 'object' || !facts?.slots) return { status: 'pending' };
  const { strict, templated, version, ...lines } = saved;
  return { status: narrationStatus(saved, facts.slots), ...lines };
}

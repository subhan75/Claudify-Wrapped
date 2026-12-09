// Saves stats.json plus a sample of the prompts counted as corrections, so the
// user can judge the matching. Both hold private data and stay on this machine.

import fs from 'node:fs';
import path from 'node:path';
import { isCorrection } from './phrases.js';

const SAMPLE_SIZE = 40;

/** Writes both files into outDir and returns a short summary for the terminal. */
export function writeReview(outDir, stats, prompts) {
  fs.mkdirSync(outDir, { recursive: true });
  const statsFile = path.join(outDir, 'stats.json');
  fs.writeFileSync(statsFile, JSON.stringify(stats, null, 2) + '\n');

  const matched = prompts.filter(
    (p) => new Date(p.time).getFullYear() === stats.year && isCorrection(p.text),
  );
  // Spread the sample across the year rather than taking only the first ones.
  const step = Math.max(1, matched.length / SAMPLE_SIZE);
  const sample = Array.from({ length: Math.min(SAMPLE_SIZE, matched.length) }, (_, i) => matched[Math.floor(i * step)]);
  const sampleFile = path.join(outDir, 'corrections-sample.txt');
  fs.writeFileSync(
    sampleFile,
    [
      `${matched.length} prompts counted as corrections. Showing ${sample.length}.`,
      'Private: these are your own words. Delete this file when you are done.',
      '',
      ...sample.map((p) => `- ${p.text.replace(/\s+/g, ' ').slice(0, 160)}`),
    ].join('\n') + '\n',
  );

  const show = (value) => (value === undefined ? 'not measurable' : value.toLocaleString('en-US'));
  return [
    `${stats.coverage.framing}`,
    `  Covers           ${stats.coverage.overall?.label ?? 'nothing'}`,
    `  Quiet months     ${stats.coverage.quietMonths.join(', ') || 'none'}`,
    `  Git slides use   ${stats.basis?.label ?? 'no git'}`,
    `  Lines / commits  ${show(stats.totals.lines)} / ${show(stats.totals.commits)}`,
    `  Active days      ${show(stats.totals.activeDays)}`,
    `  Archetype        ${stats.archetype?.name ?? 'none'}${stats.archetype?.hint ? `, with a hint of ${stats.archetype.hint.name}` : ''}`,
    `  Badges           ${stats.achievements.unlocked.map((a) => a.name).join(', ') || 'none'} (${stats.achievements.unlocked.length} of ${stats.achievements.total})`,
    ...Object.entries(stats.relationship ?? {}).map(([key, value]) => `  ${key.padEnd(16)} ${show(value)}`),
    `  API-equivalent   ${stats.bill ? `$${stats.bill.usd.toLocaleString('en-US')}` : 'not measurable'}`,
    '',
    `Saved: ${statsFile}`,
    `Saved: ${sampleFile}`,
  ].join('\n');
}

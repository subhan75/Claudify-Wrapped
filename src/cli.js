import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { isMode } from '../web/lib.js';
import { scanGit } from './git/index.js';
import { writeAtomic } from './atomic.js';
import { formatGitSummary } from './git/summary.js';
import { buildFacts, buildGuard } from './narrate/facts.js';
import { mergeDraft } from './narrate/merge.js';
import { openBrowser } from './open-browser.js';
import { resolveConfigDir } from './scan/config-dir.js';
import { scanClaudeData } from './scan/index.js';
import { formatSummary } from './scan/summary.js';
import { startServer } from './server/index.js';
import { coverageLines } from './stats/coverage-lines.js';
import { buildStats } from './stats/index.js';
import { writeReview } from './stats/report.js';

const USAGE = `Usage: node src/cli.js <command> [options]

  prepare  scan, then write stats.json, facts.json and guard.json and print what was found
  facts    print the facts Claude writes from (made by "prepare")
  check    check Claude's draft narration and keep the lines that pass   [<draft.json>] [--final]
  serve    open the deck in your browser   [--mode celebrate|roast|spicy|dare] [--saved] [--no-open]
  scan     what was found in Claude Code's local data
  git      your commits in the repositories Claude worked in
  stats    write stats.json and a sample of counted corrections

Options: --email <address>  --exclude-email <address>  --year <year>`;

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    email: { type: 'string', multiple: true },
    'exclude-email': { type: 'string', multiple: true },
    year: { type: 'string' },
    mode: { type: 'string', default: 'celebrate' },
    saved: { type: 'boolean', default: false },
    final: { type: 'boolean', default: false },
    'no-open': { type: 'boolean', default: false },
  },
});
const command = positionals[0];
const outDir = path.join(os.homedir(), 'wrapped');
const year = values.year ? Number(values.year) : new Date().getFullYear();

const gitOptions = () => ({ year, extraEmails: values.email ?? [], excludeEmails: values['exclude-email'] ?? [] });

async function collect() {
  const claude = await scanClaudeData(resolveConfigDir());
  const git = await scanGit(claude.projects, gitOptions());
  return { claude, git, stats: buildStats(claude, git, { year }) };
}

if (command === 'scan') {
  console.log(formatSummary(await scanClaudeData(resolveConfigDir())));
} else if (command === 'git') {
  const { projects } = await scanClaudeData(resolveConfigDir());
  console.log(formatGitSummary(await scanGit(projects, gitOptions())));
} else if (command === 'stats') {
  const { claude, stats } = await collect();
  // Output goes to a folder the user can see, never into Claude's own data.
  console.log(writeReview(outDir, stats, claude.prompts));
} else if (command === 'prepare') {
  const { claude, git, stats } = await collect();
  const facts = buildFacts(stats);
  const inYear = claude.prompts.filter((prompt) => new Date(prompt.time).getFullYear() === year);
  writeAtomic(path.join(outDir, 'stats.json'), `${JSON.stringify(stats, null, 2)}\n`);
  writeAtomic(path.join(outDir, 'facts.json'), `${JSON.stringify(facts, null, 2)}\n`);
  writeAtomic(path.join(outDir, 'guard.json'), `${JSON.stringify(buildGuard(stats, facts, inYear))}\n`);
  fs.rmSync(path.join(outDir, 'narration.json'), { force: true });
  console.log(coverageLines(claude, git, stats).join('\n'));
  console.log(`\nFacts to write from: run the "facts" command (they are in ${path.join(outDir, 'facts.json')})`);
  console.log(`Write your draft to: ${path.join(outDir, 'draft.json')}`);
} else if (command === 'facts') {
  try {
    process.stdout.write(fs.readFileSync(path.join(outDir, 'facts.json'), 'utf8'));
  } catch {
    console.error('There are no facts yet. Run "prepare" first.');
    process.exit(1);
  }
} else if (command === 'check') {
  const draftFile = positionals[1] ?? path.join(outDir, 'draft.json');
  let draft;
  try {
    draft = JSON.parse(fs.readFileSync(draftFile, 'utf8'));
  } catch (error) {
    console.error(`Could not read a JSON draft at ${draftFile}: ${error.message}`);
    process.exit(1);
  }
  console.log(JSON.stringify(mergeDraft(outDir, draft, { final: values.final }), null, 2));
} else if (command === 'serve') {
  if (!isMode(values.mode)) {
    console.error(`Unknown mode "${values.mode}". Choose celebrate, roast, spicy or dare.`);
    process.exit(1);
  }
  let stats;
  if (values.saved) {
    try {
      stats = JSON.parse(fs.readFileSync(path.join(outDir, 'stats.json'), 'utf8'));
    } catch {
      console.error('There is no saved scan yet. Run "prepare" first.');
      process.exit(1);
    }
  } else {
    const collected = await collect();
    stats = collected.stats;
    writeReview(outDir, stats, collected.claude.prompts);
  }
  const server = await startServer({ stats, mode: values.mode, outDir, configDir: resolveConfigDir() });
  console.log(`Your deck is open at ${server.origin}/ (only this computer can see it).`);
  console.log('Press Ctrl+C here when you are done.');
  if (!values['no-open']) openBrowser(server.url);
  else console.log(server.url);
  process.on('SIGINT', async () => {
    await server.close();
    process.exit(0);
  });
} else {
  console.error(USAGE);
  process.exitCode = 1;
}

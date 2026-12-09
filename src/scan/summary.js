// Plain-text coverage summary. Counts and dates only: never prompt text.

const DAY_MS = 24 * 60 * 60 * 1000;

const date = (time) =>
  new Date(time).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

function range(coverage) {
  if (!coverage) return 'nothing found';
  const days = Math.floor((coverage.to - coverage.from) / DAY_MS) + 1;
  return `${date(coverage.from)} – ${date(coverage.to)} (${days} days)`;
}

export function formatSummary(scan) {
  const sum = (items, pick) => items.reduce((total, item) => total + pick(item), 0);
  const count = (value) => value.toLocaleString('en-US');
  const both = scan.prompts.filter((p) => p.inHistory && p.inTranscript).length;
  const historyOnly = scan.prompts.filter((p) => !p.inTranscript).length;
  const missing = new Map();
  for (const prompt of scan.prompts.filter((p) => p.inTranscript && !p.inHistory)) {
    const client = prompt.entrypoint ?? 'unknown';
    missing.set(client, (missing.get(client) ?? 0) + 1);
  }

  return [
    'Coverage',
    `  Prompt history   ${range(scan.coverage.history)}`,
    `  Transcripts      ${range(scan.coverage.transcripts)}`,
    `  Usage cache      ${range(scan.coverage.statsCache)}`,
    '',
    'Found',
    `  Sessions         ${count(scan.sessions.length)} (${(sum(scan.sessions, (s) => s.activeMs) / 3600000).toFixed(1)} active hours)`,
    `  Prompts          ${count(scan.prompts.length)}: ${count(both)} in both sources, ${count(historyOnly)} only in history, ${count(scan.prompts.length - both - historyOnly)} only in transcripts`,
    `  Slash commands   ${count(scan.commands.length)}`,
    `  Claude replies   ${count(scan.replies.length)}`,
    `  Tool calls       ${count(scan.toolUses.length)}`,
    `  Subagent runs    ${count(scan.subagentRuns)}`,
    `  Interrupts       ${count(scan.interrupts.length)}`,
    `  Compactions      ${count(scan.compactions.length)}`,
    `  Tokens           ${count(sum(scan.usage, (u) => u.input))} in, ${count(sum(scan.usage, (u) => u.output))} out, ${count(sum(scan.usage, (u) => u.cacheWrite))} cache write, ${count(sum(scan.usage, (u) => u.cacheRead))} cache read`,
    `  Project folders  ${count(scan.projects.length)}`,
    '',
    `Prompts missing from history, by client: ${[...missing].map(([k, v]) => `${k} ${v}`).join(', ') || 'none'}`,
    `Skipped: ${scan.problems.malformedLines} bad lines, ${scan.problems.unreadableFiles} unreadable files`,
  ].join('\n');
}

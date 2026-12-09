// The lines printed right after the scan, before anything is revealed: what was
// found, and exactly which dates the review covers. The script writes these, never the model.

const fmt = (n) => n.toLocaleString('en-US');

export function coverageLines(claude, git, stats) {
  const { sources } = stats.coverage;
  const lines = [];
  if (sources.sessions) {
    lines.push(
      `Found ${fmt(claude.sessions.length)} sessions (${sources.sessions.label}). Claude Code may have cleared older ones.`,
    );
  } else {
    lines.push('Found no session transcripts on this machine.');
  }
  if (stats.headline?.commits !== undefined) {
    lines.push(
      `Found ${fmt(stats.headline.commits)} of your commits across ${fmt(stats.headline.repos)} repositories, ` +
        `${fmt(stats.headline.withClaude)} made with Claude (${sources.git.label}).`,
    );
  } else {
    lines.push('Found no commits of yours in the repositories Claude worked in.');
  }
  lines.push(stats.coverage.overall ? `Your Wrapped covers ${stats.coverage.overall.label}.` : 'I did not find any dates.');
  lines.push(stats.coverage.framing);
  return lines;
}

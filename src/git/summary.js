// Terminal summary for the user's own eyes: it names repositories and authors,
// so it must never be copied onto a share output.

const date = (time) =>
  new Date(time).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

export function formatGitSummary(result) {
  const count = (value) => value.toLocaleString('en-US');
  const sum = (key) => result.commits.reduce((total, c) => total + c[key], 0);
  const tagged = result.commits.filter((c) => c.tagged);
  const languages = {};
  for (const commit of result.commits) {
    for (const [language, lines] of Object.entries(commit.languages)) {
      languages[language] = (languages[language] ?? 0) + lines;
    }
  }
  const top = Object.entries(languages).sort((a, b) => b[1] - a[1]).slice(0, 5);

  return [
    `Git, ${result.year}`,
    `  Range            ${result.coverage ? `${date(result.coverage.from)} – ${date(result.coverage.to)}` : 'no commits found'}`,
    `  Your commits     ${count(result.commits.length)}, of which ${count(tagged.length)} made with Claude`,
    `  Lines added      ${count(sum('added'))} (${count(tagged.reduce((n, c) => n + c.added, 0))} with Claude)`,
    `  Lines removed    ${count(sum('deleted'))}`,
    `  Languages        ${top.map(([name, lines]) => `${name} ${count(lines)}`).join(', ') || 'none'}`,
    `  Repositories     ${count(result.repos.length)} with your commits, ${count(result.reposScanned)} checked`,
    `  Skipped paths    ${result.skipped.missing} no longer exist, ${result.skipped.notGit} are not git repositories, ${result.skipped.unreadable} could not be read`,
    '',
    'Per repository (yours / with Claude)',
    ...result.repos.map((r) => `  ${r.commits} / ${r.tagged}  ${r.name}`),
    '',
    `Counted as you: ${result.emails.join(', ') || 'no email configured'}`,
    ...(result.autoEmails.length
      ? [`  found automatically (your GitHub account): ${result.autoEmails.join(', ')}`, '  to leave one out:  --exclude-email <address>']
      : []),
    'Other authors in these repositories (not counted):',
    ...(result.otherAuthors.length
      ? result.otherAuthors.slice(0, 15).map((a) => `  ${a.count}  ${a.email}`)
      : ['  none']),
    'If one of them is also you, add:  --email <address>',
  ].join('\n');
}

import path from 'node:path';
import { readCommits } from './log.js';
import { findRepos, privateNames, remoteOwners, shallowBoundaries } from './repos.js';
import { git } from './run.js';

async function configuredEmails(repos) {
  const emails = new Set();
  for (const repo of repos) {
    const email = (await git(repo.dir, ['config', '--get', 'user.email']))?.trim();
    if (email) emails.add(email.toLowerCase());
  }
  return emails;
}

/** Clones of one project share commits; count them as one repository. */
function groupClones(commitsByRepo) {
  const parent = commitsByRepo.map((_, i) => i);
  const root = (i) => (parent[i] === i ? i : (parent[i] = root(parent[i])));
  const owner = new Map();
  commitsByRepo.forEach((commits, i) => {
    for (const { hash } of commits) {
      if (owner.has(hash)) parent[root(i)] = root(owner.get(hash));
      else owner.set(hash, i);
    }
  });
  return commitsByRepo.map((_, i) => root(i));
}

// GitHub's private address: "<id>+<login>@users.noreply.github.com", or "<login>@..." in the old style.
const NOREPLY = /^(?:\d+\+)?([a-z0-9-]+)@users\.noreply\.github\.com$/i;

/**
 * Noreply addresses of the GitHub account that owns repositories the user commits to.
 * Someone else's address never qualifies, even in a repository the user cloned.
 */
function findOwnNoreplyAddresses(commitsByRepo, owners, configured) {
  const logins = new Set();
  commitsByRepo.forEach((commits, i) => {
    if (commits.some((commit) => configured.has(commit.email))) owners[i].forEach((owner) => logins.add(owner));
  });
  const found = new Set();
  for (const commits of commitsByRepo) {
    for (const { email } of commits) {
      const login = email.match(NOREPLY)?.[1].toLowerCase();
      if (login && logins.has(login) && !configured.has(email)) found.add(email);
    }
  }
  return found;
}

/**
 * The user's commits for one calendar year, from the repositories Claude Code
 * worked in. Each commit appears once, however many clones hold it.
 */
export async function scanGit(
  projectPaths,
  { year = new Date().getFullYear(), extraEmails = [], excludeEmails = [] } = {},
) {
  const from = new Date(year, 0, 1).getTime();
  const to = new Date(year + 1, 0, 1).getTime();
  const { repos, skipped } = await findRepos(projectPaths);

  const configured = await configuredEmails(repos);
  for (const email of extraEmails) configured.add(email.toLowerCase());

  const commitsByRepo = [];
  for (const repo of repos) {
    const all = await readCommits(repo, from, shallowBoundaries(repo));
    if (all === null) skipped.unreadable += 1;
    commitsByRepo.push((all ?? []).filter((commit) => commit.time >= from && commit.time < to));
  }

  const owners = await Promise.all(repos.map(remoteOwners));
  const auto = findOwnNoreplyAddresses(commitsByRepo, owners, configured);
  const emails = new Set([...configured, ...auto]);
  for (const email of excludeEmails) {
    emails.delete(email.toLowerCase());
    auto.delete(email.toLowerCase());
  }

  const groups = groupClones(commitsByRepo);
  const seen = new Set();
  const commits = [];
  const otherAuthors = new Map();
  commitsByRepo.forEach((list, i) => {
    for (const commit of list) {
      if (seen.has(commit.hash)) continue;
      seen.add(commit.hash);
      if (emails.has(commit.email)) commits.push({ ...commit, repo: groups[i] });
      else otherAuthors.set(commit.email, (otherAuthors.get(commit.email) ?? 0) + 1);
    }
  });
  commits.sort((a, b) => a.time - b.time);

  const names = new Set();
  for (const repo of repos) for (const name of await privateNames(repo)) names.add(name);

  const perRepo = [...new Set(commits.map((c) => c.repo))].map((id) => {
    const mine = commits.filter((c) => c.repo === id);
    return {
      id,
      name: path.basename(repos[id].dir),
      dir: repos[id].dir,
      commits: mine.length,
      tagged: mine.filter((c) => c.tagged).length,
    };
  });

  return {
    year,
    commits,
    repos: perRepo.sort((a, b) => b.commits - a.commits),
    reposScanned: repos.length,
    emails: [...emails].sort(),
    autoEmails: [...auto].sort(),
    otherAuthors: [...otherAuthors].map(([email, count]) => ({ email, count })).sort((a, b) => b.count - a.count),
    privateNames: [...names].sort(),
    coverage: commits.length ? { from: commits[0].time, to: commits.at(-1).time } : null,
    skipped,
  };
}

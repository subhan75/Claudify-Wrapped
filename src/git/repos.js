import fs from 'node:fs';
import path from 'node:path';
import { git } from './run.js';

const caseless = (value) => (process.platform === 'linux' ? value : value.toLowerCase());

/**
 * Finds the repositories behind the project paths Claude Code recorded.
 * The disk is never searched. Worktrees of one repository count once.
 */
export async function findRepos(projectPaths) {
  const repos = new Map();
  const skipped = { missing: 0, notGit: 0, unreadable: 0 };
  for (const projectPath of projectPaths) {
    if (!fs.existsSync(projectPath) || !fs.statSync(projectPath).isDirectory()) {
      skipped.missing += 1;
      continue;
    }
    const output = await git(projectPath, ['rev-parse', '--show-toplevel', '--git-common-dir']);
    if (output === null) {
      skipped.notGit += 1;
      continue;
    }
    const [top, common] = output.split('\n').map((line) => line.trim());
    const commonDir = fs.realpathSync.native(path.resolve(projectPath, common));
    if (!repos.has(caseless(commonDir))) {
      repos.set(caseless(commonDir), { dir: path.resolve(top), commonDir });
    }
  }
  return { repos: [...repos.values()], skipped };
}

/** Commits at the edge of a shallow clone appear to add the whole project. */
export function shallowBoundaries(repo) {
  try {
    return new Set(fs.readFileSync(path.join(repo.commonDir, 'shallow'), 'utf8').split(/\s+/).filter(Boolean));
  } catch {
    return new Set();
  }
}

/** Owner and repository names from a remote URL. The URL itself is never kept. */
export function namesFromRemote(url) {
  const withoutHost = url
    .trim()
    .replace(/^[a-z+]+:\/\/[^/]*/i, '') // https://user:token@host
    .replace(/^[^/\\]+@[^:]+:/, ''); // git@host:
  return withoutHost
    .replace(/\.git\/?$/, '')
    .split(/[/\\]/)
    .filter(Boolean)
    .slice(-2);
}

/** GitHub-style owners (users or organisations) of a repository's remotes, lower case. */
export async function remoteOwners(repo) {
  const remotes = (await git(repo.dir, ['config', '--get-regexp', '^remote\\..*\\.url$'])) ?? '';
  const owners = new Set();
  for (const line of remotes.split('\n').filter(Boolean)) {
    const names = namesFromRemote(line.slice(line.indexOf(' ') + 1));
    if (names.length === 2) owners.add(names[0].toLowerCase());
  }
  return owners;
}

/** Names that must never appear on a share output: folders, organisations, repositories. */
export async function privateNames(repo) {
  const names = new Set([path.basename(repo.dir)]);
  const remotes = (await git(repo.dir, ['config', '--get-regexp', '^remote\\..*\\.url$'])) ?? '';
  for (const line of remotes.split('\n').filter(Boolean)) {
    for (const name of namesFromRemote(line.slice(line.indexOf(' ') + 1))) names.add(name);
  }
  return [...names];
}

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { scanGit } from '../../src/git/index.js';
import { isClaudeTagged } from '../../src/git/log.js';
import { namesFromRemote } from '../../src/git/repos.js';
import { formatGitSummary } from '../../src/git/summary.js';
import { CLAUDE, commit, makeRepo, ME, run, tempDir } from '../helpers/repo.js';

const scan = (paths, options) => scanGit(paths, { year: 2026, ...options });
const lines = (n, word = 'line') => Array.from({ length: n }, (_, i) => `${word} ${i}`).join('\n') + '\n';
const totals = (r) => ({
  commits: r.commits.length,
  tagged: r.commits.filter((c) => c.tagged).length,
  added: r.commits.reduce((n, c) => n + c.added, 0),
  deleted: r.commits.reduce((n, c) => n + c.deleted, 0),
});

test('counts tagged and untagged commits, and leaves out other authors', async (t) => {
  const repo = makeRepo(path.join(tempDir(t), 'app'));
  commit(repo, { 'a.js': lines(10) }, 'feat: first');
  commit(repo, { 'b.py': lines(5) }, `feat: second\n\n${CLAUDE}`);
  commit(repo, { 'c.js': lines(99) }, `feat: theirs\n\n${CLAUDE}`, { email: 'other@example.com' });

  const result = await scan([repo]);
  assert.deepEqual(totals(result), { commits: 2, tagged: 1, added: 15, deleted: 0 });
  assert.deepEqual(result.commits.map((c) => c.languages), [{ JavaScript: 10 }, { Python: 5 }]);
  assert.deepEqual(result.emails, [ME]);
  assert.deepEqual(result.otherAuthors, [{ email: 'other@example.com', count: 1 }]);

  const withBoth = await scan([repo], { extraEmails: ['OTHER@example.com'] });
  assert.equal(withBoth.commits.length, 3);
});

test('merge commits and stashes are not counted', async (t) => {
  const repo = makeRepo(path.join(tempDir(t), 'app'));
  commit(repo, { 'a.js': lines(2) }, 'base');
  run(repo, ['checkout', '--quiet', '-b', 'side']);
  commit(repo, { 'b.js': lines(3) }, 'side work');
  run(repo, ['checkout', '--quiet', 'main']);
  commit(repo, { 'c.js': lines(4) }, 'main work');
  run(repo, ['merge', '--quiet', '--no-ff', '-m', 'merge side', 'side']);
  fs.writeFileSync(path.join(repo, 'a.js'), lines(50));
  run(repo, ['stash']);

  assert.deepEqual(totals(await scan([repo])), { commits: 3, tagged: 0, added: 9, deleted: 0 });
});

test('binary files add no lines, renames are not counted twice, lockfiles count', async (t) => {
  const repo = makeRepo(path.join(tempDir(t), 'app'));
  commit(repo, { 'logo.png': Buffer.from([0, 1, 2, 0, 255]), 'package-lock.json': lines(7) }, 'assets');
  commit(repo, { 'old name.js': lines(20) }, 'add');
  run(repo, ['mv', 'old name.js', 'new name.js']);
  commit(repo, {}, 'rename');

  const result = await scan([repo]);
  assert.deepEqual(result.commits.map((c) => [c.added, c.deleted, c.filesChanged]), [[7, 0, 2], [20, 0, 1], [0, 0, 1]]);
});

test('clones and worktrees count once', async (t) => {
  const base = tempDir(t);
  const repo = makeRepo(path.join(base, 'app'));
  commit(repo, { 'a.js': lines(3) }, 'one');
  run(base, ['clone', '--quiet', repo, 'copy']);
  const copy = path.join(base, 'copy');
  run(copy, ['config', 'user.email', ME]);
  commit(copy, { 'b.js': lines(4) }, 'two, only in the clone');
  run(repo, ['worktree', 'add', '--quiet', path.join(base, 'tree'), '-b', 'feature']);

  const result = await scan([repo, copy, path.join(base, 'tree')]);
  assert.deepEqual(totals(result), { commits: 2, tagged: 0, added: 7, deleted: 0 });
  assert.equal(result.reposScanned, 2, 'the worktree is not a separate repository');
  assert.equal(result.repos.length, 1, 'the clone is the same project');
});

test('deleted folders, files and plain folders are skipped', async (t) => {
  const base = tempDir(t);
  fs.mkdirSync(path.join(base, 'plain'));
  fs.writeFileSync(path.join(base, 'file.txt'), 'x');
  const result = await scan([path.join(base, 'gone'), path.join(base, 'file.txt'), path.join(base, 'plain')]);
  assert.deepEqual(result.skipped, { missing: 2, notGit: 1, unreadable: 0 });
  assert.equal(result.coverage, null);
  assert.match(formatGitSummary(result), /no commits found/);
});

test('an empty repository and a sub-folder path both work', async (t) => {
  const base = tempDir(t);
  const empty = makeRepo(path.join(base, 'empty'));
  const repo = makeRepo(path.join(base, 'app'));
  commit(repo, { 'src/deep/a.js': lines(1) }, 'one');
  const result = await scan([empty, path.join(repo, 'src', 'deep'), repo]);
  assert.equal(result.commits.length, 1);
  assert.equal(result.reposScanned, 2);
  assert.equal(result.skipped.unreadable, 0, 'an empty repository is not unreadable');
});

test('a path with spaces, "&" and other shell characters works', async (t) => {
  const repo = makeRepo(path.join(tempDir(t), "my app & co (v2) 'x' $HOME"));
  commit(repo, { 'a b & c.js': lines(2) }, 'one');
  assert.deepEqual(totals(await scan([repo])), { commits: 1, tagged: 0, added: 2, deleted: 0 });
});

test('only commits authored in the requested year are counted', async (t) => {
  const repo = makeRepo(path.join(tempDir(t), 'app'));
  commit(repo, { 'a.js': lines(1) }, 'last year', { date: '2025-06-01T12:00:00Z' });
  commit(repo, { 'b.js': lines(2) }, 'this year', { date: '2026-03-03T12:00:00Z' });
  commit(repo, { 'c.js': lines(3) }, 'next year', { date: '2027-02-01T12:00:00Z' });
  const result = await scan([repo]);
  assert.deepEqual(result.commits.map((c) => c.subject), ['this year']);
  assert.equal(result.coverage.from, Date.parse('2026-03-03T12:00:00Z'));
});

test('the edge of a shallow clone does not claim the whole project', async (t) => {
  const base = tempDir(t);
  const repo = makeRepo(path.join(base, 'app'));
  commit(repo, { 'big.js': lines(500) }, 'history');
  commit(repo, { 'a.js': lines(3) }, 'latest');
  run(base, ['clone', '--quiet', '--depth', '1', pathToFileURL(repo).href, 'shallow']);
  const shallow = path.join(base, 'shallow');
  run(shallow, ['config', 'user.email', ME]);
  assert.deepEqual(totals(await scan([shallow])), { commits: 1, tagged: 0, added: 0, deleted: 0 });
});

test('private names come from folders and remotes, never the URL or its token', async (t) => {
  const repo = makeRepo(path.join(tempDir(t), 'folder-name'));
  commit(repo, { 'a.js': lines(1) }, 'one');
  run(repo, ['remote', 'add', 'origin', 'https://dev:SECRETTOKEN@host.example/acme-corp/billing.git']);
  run(repo, ['remote', 'add', 'mirror', 'git@host.example:other-org/tool.git']);
  const { privateNames } = await scan([repo]);
  assert.deepEqual(privateNames, ['acme-corp', 'billing', 'folder-name', 'other-org', 'tool']);
  assert.deepEqual(namesFromRemote('ssh://git@host.example:22/team/thing'), ['team', 'thing']);
});

test('which trailers count as Claude', () => {
  for (const trailer of [
    CLAUDE,
    'co-authored-by: claude <noreply@anthropic.com>',
    'Co-Authored-By: Claude <someone@example.com>',
    'Co-authored-by: Claude Opus 4.1 (1M context) <x@example.com>',
  ]) {
    assert.ok(isClaudeTagged(`feat: x\n\n${trailer}\n`), trailer);
  }
  for (const message of [
    'feat: x\n\nCo-Authored-By: Claude Dupont <claude@example.fr>',
    'feat: support Co-Authored-By: Claude trailers',
    'feat: x\n\nCo-Authored-By: A Person <person@example.com>',
  ]) {
    assert.ok(!isClaudeTagged(message), message);
  }
});

test('commits are not lost when dates are out of order', async (t) => {
  const repo = makeRepo(path.join(tempDir(t), 'app'));
  commit(repo, { 'a.js': lines(1) }, 'this year, underneath', { date: '2026-02-01T12:00:00Z' });
  // Git's plain "--since" stops walking after a run of older commits like these.
  for (let i = 0; i < 12; i += 1) {
    commit(repo, { [`old${i}.js`]: lines(1) }, `old ${i}`, { date: `2024-01-${10 + i}T12:00:00Z` });
  }
  commit(repo, { 'b.js': lines(1) }, 'this year, on top', { date: '2026-03-01T12:00:00Z' });
  const result = await scan([repo]);
  assert.deepEqual(result.commits.map((c) => c.subject), ['this year, underneath', 'this year, on top']);
});

test('a repository git cannot read is reported, not counted as empty', async (t) => {
  const base = tempDir(t);
  const broken = makeRepo(path.join(base, 'broken'));
  commit(broken, { 'a.js': lines(1) }, 'one');
  fs.rmSync(path.join(broken, '.git', 'objects'), { recursive: true, force: true });
  fs.mkdirSync(path.join(broken, '.git', 'objects'));
  const result = await scan([broken]);
  assert.equal(result.skipped.unreadable, 1);
  assert.match(formatGitSummary(result), /1 could not be read/);
});

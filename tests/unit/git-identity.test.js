// A GitHub "noreply" address counts as the user only when it belongs to the
// account that owns repositories the user commits to.
import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { scanGit } from '../../src/git/index.js';
import { commit, makeRepo, ME, run, tempDir } from '../helpers/repo.js';

const scan = (paths, options) => scanGit(paths, { year: 2026, ...options });
const noreply = (login, id = '12345') => `${id}+${login}@users.noreply.github.com`;

/** A repository owned by `owner` on GitHub, with one commit by the user. */
function ownedRepo(base, owner, name = 'app') {
  const repo = makeRepo(path.join(base, name));
  run(repo, ['remote', 'add', 'origin', `https://github.com/${owner}/${name}.git`]);
  commit(repo, { 'mine.js': 'x\n' }, 'by the configured address');
  return repo;
}

test('the owner’s noreply address counts, and is reported as found automatically', async (t) => {
  const repo = ownedRepo(tempDir(t), 'Dev-Owner');
  commit(repo, { 'web.js': 'x\n' }, 'edited on github.com', { email: noreply('dev-owner') });
  const result = await scan([repo]);
  assert.equal(result.commits.length, 2);
  assert.deepEqual(result.autoEmails, [noreply('dev-owner')]);
  assert.ok(result.emails.includes(noreply('dev-owner')));
});

test('the older noreply format, without a number, counts too', async (t) => {
  const repo = ownedRepo(tempDir(t), 'dev-owner');
  commit(repo, { 'web.js': 'x\n' }, 'old style', { email: 'dev-owner@users.noreply.github.com' });
  assert.equal((await scan([repo])).commits.length, 2);
});

test('another person’s noreply address in the same repository does not count', async (t) => {
  const repo = ownedRepo(tempDir(t), 'dev-owner');
  commit(repo, { 'a.js': 'x\n' }, 'a collaborator', { email: noreply('someone-else', '999') });
  const result = await scan([repo]);
  assert.equal(result.commits.length, 1);
  assert.deepEqual(result.autoEmails, []);
  assert.deepEqual(result.otherAuthors, [{ email: noreply('someone-else', '999'), count: 1 }]);
});

test('lookalike addresses do not count', async (t) => {
  const repo = ownedRepo(tempDir(t), 'dev-owner');
  for (const email of [
    '12345+dev-owner@users.noreply.github.com.example.com',
    '12345+dev-owner@users.noreply.github.org',
    '12345+dev-owner@noreply.github.com',
    'x+12345+dev-owner@users.noreply.github.com',
    'dev-owner@example.com',
  ]) {
    commit(repo, { [`f${email.length}.js`]: 'x\n' }, 'lookalike', { email });
  }
  assert.equal((await scan([repo])).commits.length, 1);
});

test('someone else’s repository does not make their address yours', async (t) => {
  const base = tempDir(t);
  const theirs = makeRepo(path.join(base, 'theirs'));
  run(theirs, ['remote', 'add', 'origin', 'https://github.com/alice/theirs.git']);
  commit(theirs, { 'a.js': 'x\n' }, 'alice’s own work', { email: noreply('alice', '777') });
  // The user never committed here with their own address.
  const result = await scan([theirs]);
  assert.equal(result.commits.length, 0);
  assert.deepEqual(result.autoEmails, []);
});

test('once recognised, the same account counts in repositories without a remote', async (t) => {
  const base = tempDir(t);
  const owned = ownedRepo(base, 'dev-owner', 'owned');
  const local = makeRepo(path.join(base, 'local-only'));
  commit(local, { 'a.js': 'x\n' }, 'web edit', { email: noreply('dev-owner') });
  const result = await scan([owned, local]);
  assert.equal(result.commits.length, 2);
});

test('merge commits made through the noreply address are still not counted', async (t) => {
  const repo = ownedRepo(tempDir(t), 'dev-owner');
  run(repo, ['checkout', '--quiet', '-b', 'side']);
  commit(repo, { 's.js': 'x\n' }, 'side work');
  run(repo, ['checkout', '--quiet', 'main']);
  commit(repo, { 'm.js': 'x\n' }, 'main work');
  run(repo, ['merge', '--quiet', '--no-ff', '-m', 'Merge pull request #1', 'side'], {
    GIT_AUTHOR_EMAIL: noreply('dev-owner'),
    GIT_COMMITTER_EMAIL: noreply('dev-owner'),
    GIT_AUTHOR_NAME: 'x',
    GIT_COMMITTER_NAME: 'x',
  });
  assert.equal((await scan([repo])).commits.length, 3);
});

test('an address can be excluded by the user', async (t) => {
  const repo = ownedRepo(tempDir(t), 'dev-owner');
  commit(repo, { 'web.js': 'x\n' }, 'edited on github.com', { email: noreply('dev-owner') });
  const result = await scan([repo], { excludeEmails: [noreply('dev-owner').toUpperCase()] });
  assert.equal(result.commits.length, 1);
  assert.deepEqual(result.autoEmails, []);
  assert.ok(!result.emails.includes(noreply('dev-owner')));
  assert.deepEqual(result.emails, [ME]);
});

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { readJsonl } from '../../src/scan/jsonl.js';
import { makeHome } from '../helpers/temp.js';

// On Windows a folder cannot be removed while a file in it is still closing.
test('the file is fully closed by the time reading finishes', async (t) => {
  const home = makeHome(t, { 'a.jsonl': '{"n":1}\n{"n":2}\n', 'empty.jsonl': '' });
  const open = fs.createReadStream;
  const streams = [];
  t.mock.method(fs, 'createReadStream', (...args) => {
    const stream = open(...args);
    streams.push(stream);
    return stream;
  });
  const problems = { malformedLines: 0, unreadableFiles: 0 };

  for (const name of ['a.jsonl', 'empty.jsonl', 'missing.jsonl']) {
    await readJsonl(path.join(home, name), problems, () => {});
    assert.equal(streams.at(-1).closed, true, `${name} was left open`);
  }
  // A failure while handling an entry must not leave the file open either.
  await readJsonl(path.join(home, 'a.jsonl'), problems, () => {
    throw new Error('boom');
  });
  assert.equal(streams.at(-1).closed, true, 'left open after an error');
});

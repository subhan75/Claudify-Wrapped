import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { scanClaudeData } from '../../src/scan/index.js';
import { cleanPrompt, slashCommand } from '../../src/scan/prompt-text.js';
import { formatSummary } from '../../src/scan/summary.js';
import { historyLine, jsonl, makeHome, userLine } from '../helpers/temp.js';

const T = '2026-11-20T09:00:00.000Z';

test('a missing config directory gives an empty result', async (t) => {
  const scan = await scanClaudeData(path.join(makeHome(t), 'does-not-exist'));
  assert.equal(scan.prompts.length + scan.sessions.length, 0);
  assert.deepEqual(scan.coverage, { history: null, transcripts: null, statsCache: null });
  assert.deepEqual(scan.problems, { malformedLines: 0, unreadableFiles: 0 });
  assert.match(formatSummary(scan), /Prompt history\s+nothing found/);
});

test('each source works without the others', async (t) => {
  const onlyHistory = await scanClaudeData(makeHome(t, { 'history.jsonl': jsonl(historyLine('hi', T)) }));
  assert.equal(onlyHistory.prompts.length, 1);
  assert.equal(onlyHistory.coverage.transcripts, null);

  const onlyTranscript = await scanClaudeData(makeHome(t, { 'projects/p/s1.jsonl': jsonl(userLine('hi', T)) }));
  assert.equal(onlyTranscript.prompts.length, 1);
  assert.equal(onlyTranscript.coverage.history, null);
});

test('BOM, CRLF, blank, empty and broken files do not crash', async (t) => {
  const home = makeHome(t, {
    'history.jsonl': `\ufeff${JSON.stringify(historyLine('first', T))}\r\n\r\nnot json\r\nnull\r\n42\r\n`,
    'stats-cache.json': '{ broken',
    'projects/p/empty.jsonl': '',
    'projects/p/s1.jsonl': jsonl(userLine('second', T), { type: 'user' }, { type: 'unknown-kind', timestamp: T }),
    'projects/p/half.jsonl': '{"type":"user","timest',
  });
  const scan = await scanClaudeData(home);
  assert.deepEqual(scan.prompts.map((p) => p.text).sort(), ['first', 'second']);
  assert.equal(scan.statsCache, null);
  // "not json", "null", "42", the broken stats file and the half-written line.
  assert.deepEqual(scan.problems, { malformedLines: 5, unreadableFiles: 0 });
});

/** Makes a file unreadable the way each system does it; returns an undo function. */
async function lock(file) {
  if (process.platform !== 'win32') {
    fs.chmodSync(file, 0o000);
    return async () => fs.chmodSync(file, 0o600);
  }
  // Windows: another process holds the file open and shares it with nobody.
  const script =
    "$s=[IO.File]::Open($env:LOCK_FILE,'Open','Read','None');[Console]::Out.WriteLine('locked');[Console]::In.ReadLine()|Out-Null;$s.Close()";
  const holder = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
    env: { ...process.env, LOCK_FILE: file },
  });
  await new Promise((resolve, reject) => {
    holder.stdout.once('data', resolve);
    holder.once('error', reject);
    holder.once('exit', (code) => reject(new Error(`lock helper exited with ${code}`)));
  });
  return () =>
    new Promise((resolve) => {
      holder.once('exit', resolve);
      holder.stdin.end('\n');
    });
}

test('a locked file is skipped and counted, the rest is still read', async (t) => {
  const home = makeHome(t, {
    'projects/p/locked.jsonl': jsonl(userLine('secret', T, { sessionId: 'a' })),
    'projects/p/open.jsonl': jsonl(userLine('visible', T, { sessionId: 'b' })),
  });
  const unlock = await lock(path.join(home, 'projects/p/locked.jsonl'));
  try {
    const scan = await scanClaudeData(home);
    assert.deepEqual(scan.prompts.map((p) => p.text), ['visible']);
    assert.equal(scan.problems.unreadableFiles, 1);
  } finally {
    await unlock();
  }
});

test('a prompt in both sources counts once, even when the times differ', async (t) => {
  const home = makeHome(t, {
    'history.jsonl': jsonl(
      historyLine('Run   the Tests', '2026-11-20T09:00:00Z'),
      historyLine('look at [Pasted text #1 +20 lines] please', '2026-11-20T09:20:00Z'),
    ),
    'projects/p/s1.jsonl': jsonl(
      userLine('run the tests', '2026-11-20T09:04:00Z'),
      userLine('look at <pasted_content id="1">stack trace</pasted_content id="1"> please', '2026-11-20T09:20:01Z'),
    ),
  });
  const { prompts } = await scanClaudeData(home);
  assert.deepEqual(prompts.map((p) => [p.inHistory, p.inTranscript]), [[true, true], [true, true]]);
  assert.ok(!prompts[1].text.includes('stack trace'), 'pasted text is not the user’s words');
});

test('different prompts at the same moment are not merged', async (t) => {
  const home = makeHome(t, {
    'history.jsonl': jsonl(historyLine('first', T)),
    'projects/p/s1.jsonl': jsonl(userLine('second', T)),
  });
  assert.equal((await scanClaudeData(home)).prompts.length, 2);
});

test('the same words typed twice stay two prompts', async (t) => {
  const home = makeHome(t, {
    'history.jsonl': jsonl(historyLine('yes', '2026-11-20T09:00:00Z'), historyLine('yes', '2026-11-20T09:01:00Z')),
    'projects/p/s1.jsonl': jsonl(
      userLine('yes', '2026-11-20T09:00:01Z'),
      userLine('yes', '2026-11-20T09:01:01Z'),
      userLine('yes', '2026-11-22T09:00:00Z'),
    ),
  });
  const { prompts } = await scanClaudeData(home);
  assert.equal(prompts.length, 3);
  assert.equal(prompts.filter((p) => p.inHistory).length, 2);
});

test('injected blocks are stripped and slash commands recognised', () => {
  assert.deepEqual(cleanPrompt('<system-reminder>x</system-reminder>\nhello'), { text: 'hello', hasPaste: false });
  assert.deepEqual(cleanPrompt('[Image #1] what is this'), { text: 'what is this', hasPaste: true });
  assert.equal(cleanPrompt('make a <div> bold').text, 'make a <div> bold');
  assert.equal(
    slashCommand('<command-message>review</command-message><command-name>/review</command-name><command-args>PR 2</command-args>'),
    '/review PR 2',
  );
});

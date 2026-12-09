import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { scanClaudeData } from '../../src/scan/index.js';
import { makeHome } from '../helpers/temp.js';

const TARGET_BYTES = 100 * 1024 * 1024;
const LIMIT_MS = 20_000;

test('100 MB of transcripts scans in under 20 seconds', async (t) => {
  const home = makeHome(t);
  const dir = path.join(home, 'projects', 'big');
  fs.mkdirSync(dir, { recursive: true });
  const filler = 'lorem ipsum '.repeat(150);
  let written = 0;
  let id = 0;
  for (let file = 0; written < TARGET_BYTES; file += 1) {
    const lines = [];
    for (let i = 0; i < 1000; i += 1, id += 1) {
      const common = {
        uuid: `u${id}`,
        sessionId: `s${file}`,
        timestamp: new Date(Date.UTC(2026, 0, 1) + id * 1000).toISOString(),
        cwd: '/Users/dev/work/big',
      };
      const entry =
        i % 2 === 0
          ? { ...common, type: 'user', origin: { kind: 'human' }, message: { role: 'user', content: filler } }
          : {
              ...common,
              type: 'assistant',
              message: {
                id: `m${id}`,
                model: 'claude-sonnet-5',
                content: [{ type: 'text', text: filler }],
                usage: { input_tokens: 1, output_tokens: 1 },
              },
            };
      lines.push(JSON.stringify(entry));
    }
    const content = lines.join('\n') + '\n';
    fs.writeFileSync(path.join(dir, `s${file}.jsonl`), content);
    written += content.length;
  }

  const started = performance.now();
  const scan = await scanClaudeData(home);
  const elapsed = performance.now() - started;

  t.diagnostic(`scanned ${(written / 1048576).toFixed(0)} MB, ${id} lines, in ${(elapsed / 1000).toFixed(1)} s`);
  assert.equal(scan.prompts.length, id / 2);
  assert.ok(elapsed < LIMIT_MS, `took ${elapsed} ms`);
});

// A made-up but complete user: Claude Code's raw local files plus a real git repository they
// worked in, so a test can run the product end to end exactly as a user would.
import fs from 'node:fs';
import path from 'node:path';
import { commit, makeRepo } from './repo.js';

const CLAUDE_TRAILER = 'Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>';
const iso = (month, day, hour, minute = 0) => new Date(Date.UTC(2026, month - 1, day, hour, minute)).toISOString();

/** Builds the world under base. Returns the folders to point the product at. */
export function makeWorld(base) {
  const repo = makeRepo(path.join(base, 'work', 'demo-shop'));
  for (let i = 0; i < 26; i += 1) {
    const day = 2 + (i % 20);
    const tagged = i < 22;
    commit(
      repo,
      { [`src/part${i}.js`]: Array.from({ length: 30 + i }, (_, n) => `line ${n}`).join('\n') + '\n', [`lib/tool${i % 3}.py`]: `x = ${i}\n` },
      `${i % 4 === 0 ? 'fix' : 'feat'}: part ${i}${tagged ? `\n\n${CLAUDE_TRAILER}` : ''}`,
      { date: iso(3 + (i % 7), day, [9, 14, 22, 1][i % 4], i) },
    );
  }

  const config = path.join(base, 'claude');
  const folder = path.join(config, 'projects', 'demo-shop');
  fs.mkdirSync(folder, { recursive: true });
  const history = [];
  let uuid = 0;
  for (let s = 0; s < 6; s += 1) {
    const sessionId = `00000000-0000-4000-8000-00000000010${s}`;
    const lines = [];
    const at = (minute) => iso(4 + s, 10, 10, minute);
    const entry = (minute, extra) => ({ uuid: `u${(uuid += 1)}`, sessionId, timestamp: at(minute), cwd: repo, entrypoint: 'cli', isSidechain: false, ...extra });
    for (let p = 0; p < 6; p += 1) {
      const text = p === 2 ? 'no, that is wrong, try again' : p === 4 ? 'please add tests for the cart' : `build step ${p} of the shop`;
      lines.push(entry(p * 6, { type: 'user', origin: { kind: 'human' }, promptSource: 'typed', message: { role: 'user', content: [{ type: 'text', text }] } }));
      history.push({ display: text, pastedContents: {}, timestamp: Date.parse(at(p * 6)), project: repo, sessionId });
      lines.push(entry(p * 6 + 1, {
        type: 'assistant',
        requestId: `r${uuid}`,
        message: {
          id: `m${uuid}`, role: 'assistant', model: 'claude-sonnet-5-5',
          content: [
            { type: 'text', text: p === 2 ? "You're absolutely right." : 'On it.' },
            { type: 'tool_use', id: `t${uuid}a`, name: 'Edit', input: { file_path: path.join(repo, 'src', `part${p}.js`) } },
            { type: 'tool_use', id: `t${uuid}b`, name: 'Bash', input: { command: 'npm test' } },
            { type: 'tool_use', id: `t${uuid}c`, name: 'Read', input: { file_path: path.join(repo, 'lib', `tool${p % 3}.py`) } },
          ],
          usage: { input_tokens: 2000, output_tokens: 900, cache_creation_input_tokens: 1000, cache_read_input_tokens: 40000 },
        },
      }));
    }
    fs.writeFileSync(path.join(folder, `${sessionId}.jsonl`), lines.map((l) => JSON.stringify(l)).join('\n') + '\n');
  }
  fs.writeFileSync(path.join(config, 'history.jsonl'), history.map((h) => JSON.stringify(h)).join('\n') + '\n');
  return { config, repo, home: path.join(base, 'home') };
}

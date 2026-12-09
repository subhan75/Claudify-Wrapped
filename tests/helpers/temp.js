import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** A throwaway Claude data folder built from { 'relative/path': 'content' }. */
export function makeHome(t, files = {}) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'claudify-data-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  for (const [name, content] of Object.entries(files)) {
    const target = path.join(home, name);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, content);
  }
  return home;
}

export const jsonl = (...entries) => entries.map((entry) => JSON.stringify(entry)).join('\n') + '\n';

export const historyLine = (display, time, extra = {}) => ({
  display,
  pastedContents: {},
  timestamp: Date.parse(time),
  project: '/Users/dev/work/sample-app',
  sessionId: 's1',
  ...extra,
});

export const userLine = (text, time, extra = {}) => ({
  type: 'user',
  sessionId: 's1',
  timestamp: time,
  cwd: '/Users/dev/work/sample-app',
  origin: { kind: 'human' },
  message: { role: 'user', content: [{ type: 'text', text }] },
  ...extra,
});

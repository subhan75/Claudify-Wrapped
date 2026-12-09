// Writes small, entirely made-up Claude Code data folders for tests.
// The field names follow what Claude Code writes locally; every value is invented.
// Run "npm run fixtures" after changing this file.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const PLATFORMS = {
  macos: { project: '/Users/dev/work/sample-app', folder: '-Users-dev-work-sample-app', eol: '\n' },
  windows: { project: 'C:\\Users\\dev\\work\\sample-app', folder: 'C--Users-dev-work-sample-app', eol: '\r\n' },
};

const SESSION = '00000000-0000-4000-8000-000000000001';
const RESUMED = '00000000-0000-4000-8000-000000000002';
// All times are UTC on invented days.
const at = (time, day = '2026-11-20') => new Date(`${day}T${time}:00.000Z`);

function buildFiles({ project, folder, eol }) {
  const lines = (entries) =>
    entries.map((entry) => (typeof entry === 'string' ? entry : JSON.stringify(entry))).join(eol) + eol;
  let nextId = 0;
  const base = (when, extra) => ({
    uuid: `entry-${(nextId += 1)}`,
    sessionId: SESSION,
    timestamp: when.toISOString(),
    cwd: project,
    entrypoint: 'cli',
    isSidechain: false,
    ...extra,
  });
  const usage = {
    input_tokens: 100,
    output_tokens: 50,
    cache_creation_input_tokens: 10,
    cache_read_input_tokens: 20,
    cache_creation: { ephemeral_1h_input_tokens: 4, ephemeral_5m_input_tokens: 6 },
  };
  const reply = (when, id, part, extra = {}, model = 'claude-sonnet-5') =>
    base(when, {
      type: 'assistant',
      requestId: `req_${id}`,
      message: { id: `msg_${id}`, role: 'assistant', model, content: [part], usage },
      ...extra,
    });
  const user = (when, content, extra = {}) =>
    base(when, { type: 'user', message: { role: 'user', content }, ...extra });
  const text = (value) => ({ type: 'text', text: value });
  const human = { promptSource: 'typed', origin: { kind: 'human' } };
  const tool = (id, name, input) => ({ type: 'tool_use', id, name, input });

  const first = user(at('09:00'), [text('add a login page')], human);
  const firstReply = reply(at('09:01'), '1', text('I will add it.'));

  const session = [
    first,
    firstReply,
    // The same reply continues on a second line with the same usage figures.
    reply(at('09:01'), '1', tool('tool_1', 'Edit', { file_path: 'login.js' })),
    user(at('09:02'), [{ type: 'tool_result', tool_use_id: 'tool_1', content: 'ok' }], {
      toolUseResult: { ok: true },
    }),
    user(at('09:04'), [text('no, that is wrong')], human),
    reply(at('09:05'), '2', text('You\u0027re absolutely right.')),
    // 54 minutes of silence, then work continues in an editor.
    user(
      at('10:00'),
      [text('<ide_opened_file>The user opened login.js</ide_opened_file>'), text('please fix the button')],
      { promptSource: 'sdk', origin: { kind: 'human' }, entrypoint: 'claude-vscode' },
    ),
    reply(at('10:01'), '4', tool('tool_2', 'Bash', { command: 'git add . && git commit -m wip' })),
    user(at('10:02'), [text('[Request interrupted by user]')]),
    user(at('10:03'), 'Caveat: added by the client.', { isMeta: true }),
    user(at('10:04'), 'This session is being continued.', { isCompactSummary: true }),
    base(at('10:05'), { type: 'system', subtype: 'compact_boundary', compactMetadata: { trigger: 'auto' } }),
    user(at('10:06'), '<task-notification>done</task-notification>', {
      promptSource: 'system',
      origin: { kind: 'task-notification' },
    }),
    user(at('10:07'), '<command-name>/clear</command-name><command-args></command-args>'),
    reply(at('10:08'), 'synthetic', text('No response requested.'), {}, '<synthetic>'),
  ];

  // A resumed session starts with copies of earlier entries (same uuid).
  const resumed = [
    { ...first, sessionId: RESUMED },
    { ...firstReply, sessionId: RESUMED },
    // Older Claude Code versions record no 'origin'.
    user(at('12:00', '2026-12-01'), 'thanks, ship it', { sessionId: RESUMED }),
    reply(at('12:10', '2026-12-01'), '5', text('Shipped.'), { sessionId: RESUMED }),
  ];

  const subagent = [reply(at('09:06'), '3', text('Searched the project.'), { isSidechain: true })];

  const past = (display, when, sessionId = SESSION) => ({
    display,
    pastedContents: {},
    timestamp: when.getTime(),
    project,
    sessionId,
  });
  const history = [
    past('set up the repo', at('18:00', '2026-03-05'), 'old-session'),
    past('add a login page', at('09:00')),
    past('no, that is wrong', at('09:04')),
    '{ this line is cut off',
    past('/clear', at('10:07')),
  ];

  const stats = {
    version: 2,
    lastComputedDate: '2026-11-20',
    dailyActivity: [{ date: '2026-11-20', messageCount: 6, sessionCount: 1, toolCallCount: 1 }],
    totalSessions: 1,
    totalMessages: 6,
  };

  return {
    'history.jsonl': lines(history),
    'stats-cache.json': JSON.stringify(stats, null, 2) + '\n',
    [`projects/${folder}/${SESSION}.jsonl`]: lines(session),
    [`projects/${folder}/${RESUMED}.jsonl`]: lines(resumed),
    [`projects/${folder}/${SESSION}/subagents/agent-1.jsonl`]: lines(subagent),
  };
}

export function generate(outDir) {
  for (const [name, platform] of Object.entries(PLATFORMS)) {
    const home = path.join(outDir, `claude-home-${name}`);
    fs.rmSync(home, { recursive: true, force: true });
    for (const [file, content] of Object.entries(buildFiles(platform))) {
      const target = path.join(home, file);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, content);
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  generate(fileURLToPath(new URL('.', import.meta.url)));
}

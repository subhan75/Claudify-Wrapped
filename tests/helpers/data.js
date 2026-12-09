// Builds made-up scanner results, so rules can be tested at exact thresholds.
import { buildStats } from '../../src/stats/index.js';

/** Local time in 2026. 2 March is a Monday; 6 March a Friday; 7 March a Saturday. */
export const at = (month, day, hour = 12, minute = 0) => new Date(2026, month - 1, day, hour, minute).getTime();

export const many = (count, build) => Array.from({ length: count }, (_, i) => build(i));

export const commit = (extra = {}) => ({
  time: at(3, 2),
  tagged: true,
  added: 10,
  deleted: 0,
  filesChanged: 1,
  languages: { JavaScript: 10 },
  messageLength: 20,
  subject: 'feat: something',
  repo: 0,
  ...extra,
});

export const prompt = (extra = {}) => ({
  time: at(3, 2),
  sessionId: 's0',
  project: '/Users/dev/work/sample-app',
  text: 'add a thing',
  inHistory: true,
  ...extra,
});

export const session = (i = 0, { start = at(3, 2), minutes = 30, ...extra } = {}) => ({
  id: `s${i}`,
  project: '/Users/dev/work/sample-app',
  start,
  end: start + minutes * 60_000,
  activeMs: minutes * 60_000,
  ...extra,
});

export const use = (name, extra = {}) => ({
  time: at(3, 2),
  sessionId: 's0',
  name,
  file: null,
  skill: null,
  runsGitCommit: false,
  ...extra,
});

export function stats(claude = {}, commits = [], gitExtra = {}) {
  return buildStats(
    {
      prompts: [],
      sessions: [],
      replies: [],
      toolUses: [],
      usage: [],
      interrupts: [],
      compactions: [],
      subagentsBySession: {},
      statsCache: null,
      projects: [],
      ...claude,
    },
    { commits, repos: [{ id: 0, name: 'sample-app' }], privateNames: [], ...gitExtra },
    { year: 2026 },
  );
}

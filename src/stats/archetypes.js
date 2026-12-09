// Each rule scores how far past its threshold the user is: 1 means "just there".
// The highest score wins; ties go to the rule listed first.

const MIN_EVENTS = 20; // shares of a handful of events say nothing

const percent = (value) => `${Math.round(value * 100)}%`;
const one = (value) => Math.round(value * 10) / 10;
const stat = (label, value) => ({ label, value });

const atLeast = (value, threshold) => (value === undefined ? null : value / threshold);
const atMost = (value, threshold) => (value === undefined ? null : value === 0 ? 2 : threshold / value);
const both = (a, b) => (a === null || b === null ? null : Math.min(a, b));

export const ARCHETYPES = [
  {
    id: 'night-shift',
    name: 'The Night Shift',
    over: true,
    score: (m) => (m.events >= MIN_EVENTS ? atLeast(m.nightShare, 0.3) : null),
    evidence: (m) => [stat('activity from 10pm to 4am', percent(m.nightShare)), stat('active days', m.activeDays)],
  },
  {
    id: 'micromanager',
    name: 'The Micromanager',
    score: (m) => (m.prompts >= MIN_EVENTS ? atLeast(m.correctionsPerSession, 3) : null),
    evidence: (m) => [stat('corrections per session', one(m.correctionsPerSession)), stat('corrections', m.corrections)],
  },
  {
    id: 'delegator',
    name: 'The Delegator',
    score: (m) => (m.subagentRuns >= 5 ? atLeast(m.subagentsPerSession, 1) : null),
    evidence: (m) => [stat('subagents launched', m.subagentRuns), stat('per session', one(m.subagentsPerSession))],
  },
  {
    id: 'vibe-coder',
    name: 'The Vibe Coder',
    score: (m) =>
      m.editCalls >= MIN_EVENTS ? both(atMost(m.readsPerEdit, 0.5), atMost(m.correctionRate, 0.05)) : null,
    evidence: (m) => [
      stat('file reads per edit', one(m.readsPerEdit)),
      stat('prompts that were corrections', percent(m.correctionRate)),
    ],
  },
  {
    id: 'archaeologist',
    name: 'The Archaeologist',
    score: (m) => (m.lookups >= MIN_EVENTS ? atLeast(m.lookupsPerEdit, 4) : null),
    evidence: (m) => [stat('reads and searches per edit', one(m.lookupsPerEdit)), stat('files read', m.filesRead)],
  },
  {
    id: 'shipper',
    name: 'The Shipper',
    score: (m) => (m.commits >= MIN_EVENTS ? atLeast(m.commitsPerActiveDay, 5) : null),
    evidence: (m) => [stat('commits per shipping day', one(m.commitsPerActiveDay)), stat('commits', m.commits)],
  },
  {
    id: 'perfectionist',
    name: 'The Perfectionist',
    score: (m) => (m.editCalls >= MIN_EVENTS ? atLeast(m.editsPerFile, 5) : null),
    evidence: (m) => [stat('edits per file', one(m.editsPerFile)), stat('files edited', m.filesEdited)],
  },
  {
    id: 'polyglot',
    name: 'The Polyglot',
    score: (m) => atLeast(m.languages, 5),
    evidence: (m) => [stat('languages', m.languages), stat('lines shipped', m.lines)],
  },
  {
    id: 'explorer',
    name: 'The Explorer',
    score: (m) => atLeast(m.repos, 10),
    evidence: (m) => [stat('repositories', m.repos), stat('commits', m.commits)],
  },
  {
    id: 'marathoner',
    name: 'The Marathoner',
    score: (m) => (m.sessions >= 3 ? atLeast(m.averageSessionHours, 2) : null),
    evidence: (m) => [
      stat('hours in an average session', one(m.averageSessionHours)),
      stat('active hours', one(m.activeHours)),
    ],
  },
  {
    id: 'speedrunner',
    name: 'The Speedrunner',
    score: (m) =>
      m.sessions >= 5 ? both(atMost(m.medianSessionMinutes, 20), atLeast(m.outputPerSession, 5)) : null,
    evidence: (m) => [
      stat('minutes in a typical session', Math.round(m.medianSessionMinutes)),
      stat('files and commits per session', one(m.outputPerSession)),
    ],
  },
  {
    id: 'weekend-warrior',
    name: 'The Weekend Warrior',
    over: true,
    score: (m) => (m.events >= MIN_EVENTS ? atLeast(m.weekendShare, 0.35) : null),
    evidence: (m) => [stat('activity on weekends', percent(m.weekendShare)), stat('active days', m.activeDays)],
  },
];

export const ROOKIE = { id: 'rookie', name: 'The Rookie' };

/** The winner, its "hint of" and the stats that earned it; null if nothing is measurable. */
export function pickArchetype(metrics) {
  const scored = ARCHETYPES.map((rule, order) => ({ rule, order, score: rule.score(metrics) }))
    .filter((item) => item.score !== null)
    .map((item) => ({
      ...item,
      // "Over 30%" means exactly 30% does not qualify.
      qualifies: item.rule.over ? item.score > 1 + 1e-9 : item.score >= 1 - 1e-9,
    }))
    .sort((a, b) => b.qualifies - a.qualifies || b.score - a.score || a.order - b.order);
  if (!scored.length) return null;
  const [winner, second] = scored;
  return {
    id: winner.rule.id,
    name: winner.rule.name,
    hint: second && second.score >= 0.5 ? { id: second.rule.id, name: second.rule.name } : null,
    evidence: [...winner.rule.evidence(metrics), stat('prompts', metrics.prompts)]
      .filter((item) => item.value !== undefined)
      .slice(0, 3),
    qualified: scored.filter((item) => item.qualifies).map((item) => item.rule.id),
  };
}

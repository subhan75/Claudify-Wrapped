import { h } from './dom.js';
import { narrationFor } from './narration.js';
import { retentionControl } from './retention.js';
import { buildShare } from './share.js';
import { FORMATS, fmt, fmtPercent, heroLine, MODES, planMultiple, sourceBadge, timelineBar } from './lib.js';

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

/** A number that counts up when its slide appears. Its final text is always the real value. */
const stat = (path, value, format = 'int') =>
  h('span', { class: 'big', 'data-stat': path, 'data-format': format }, FORMATS[format](value));

const PENDING = 'Claude is still writing this part…';

/** What Claude wrote for a slide, as page elements. Only ever text nodes. */
export function narrationNodes(value) {
  if (typeof value === 'string') return value.split(/\n{2,}/).map((paragraph) => h('p', { class: 'narration' }, paragraph));
  if (Array.isArray(value)) return [h('ol', { class: 'narration-list' }, value.map((item) => h('li', {}, item)))];
  return [
    h('p', { class: 'narration rating' }, value.rating),
    h('ul', { class: 'narration-list' }, value.strengths.map((item) => h('li', {}, item))),
    h('p', { class: 'narration' }, value.growth),
  ];
}

/** Where Claude's own words go. Until they arrive, a placeholder says so. */
function narrated(ctx, id) {
  const value = narrationFor(ctx.narration, ctx.mode, id);
  return h(
    'div', { class: 'narration-slot', 'data-for': id, 'data-narration': value === undefined ? 'pending' : 'ready' },
    value === undefined ? h('p', { class: 'narration pending' }, PENDING) : narrationNodes(value),
  );
}

/** Fills in whatever has arrived since the page was built. Safe to call again and again. */
export function fillNarration(root, ctx) {
  for (const slot of root.querySelectorAll('[data-for]')) {
    const value = narrationFor(ctx.narration, ctx.mode, slot.dataset.for);
    if (value === undefined || slot.dataset.narration === 'ready') continue;
    slot.replaceChildren(...narrationNodes(value));
    slot.dataset.narration = 'ready';
  }
}

function shell(id, ctx, ...content) {
  return h(
    'section',
    { class: 'slide', 'data-slide': id, hidden: true, 'aria-labelledby': `title-${id}` },
    h('div', { class: 'slide-body' }, ...content),
    h('p', { class: 'source', 'data-source': '' }, sourceBadge(id, ctx.stats)),
  );
}

const title = (id, text) => h('h2', { id: `title-${id}`, class: 'title' }, text);

function receipt(ctx) {
  const { coverage, year } = ctx.stats;
  const rows = [['sessions', 'Sessions'], ['git', 'Git'], ['history', 'Prompt history']]
    .filter(([key]) => coverage.sources[key])
    .map(([key, name]) => {
      const range = coverage.sources[key];
      const { left, width } = timelineBar(range, year);
      const bar = h('span', { class: 'bar' });
      bar.style.setProperty('--left', `${left}%`);
      bar.style.setProperty('--width', `${width}%`);
      return h('li', { class: 'timeline-row' }, h('span', { class: 'row-name' }, `${name}: ${range.label}`), h('span', { class: 'track', 'aria-hidden': 'true' }, bar));
    });
  return shell(
    'receipt', ctx,
    title('receipt', coverage.overall ? `Here's what I could remember: ${coverage.overall.label}` : "I couldn't find anything to remember."),
    h('p', { class: 'lead' }, coverage.framing),
    h('ul', { class: 'timeline' }, rows),
    coverage.quietMonths.map((month) => h('p', { class: 'note' }, `${month}: nothing found.`)),
    h('p', { class: 'note' }, coverage.machine),
  );
}

function headline(ctx) {
  const { headline: data, basis } = ctx.stats;
  if (data.commits !== undefined) {
    const own = basis?.kind === 'claude' ? 'lines shipped with Claude' : 'lines in all your commits';
    return shell(
      'headline', ctx,
      title('headline', `You made ${fmt(data.commits)} commits this year. ${fmt(data.withClaude)} were made with Claude.`),
      stat('totals.lines', ctx.stats.totals.lines),
      h('p', { class: 'lead' }, own),
      h('p', { class: 'lead' }, data.message),
      h('p', { class: 'note' }, `Across ${fmt(data.repos)} repositories.`),
    );
  }
  if (data.sessions !== undefined) {
    return shell(
      'headline', ctx,
      title('headline', 'Here is what a stretch of working with Claude looks like.'),
      stat('headline.sessions', data.sessions),
      h('p', { class: 'lead' }, `sessions, ${data.activeHours} hours, ${fmt(data.filesEdited)} files edited`),
    );
  }
  return shell(
    'headline', ctx,
    title('headline', 'Here is your year of prompts.'),
    stat('headline.prompts', data.prompts),
    h('p', { class: 'lead' }, `prompts over ${fmt(data.activeDays)} days`),
  );
}

function clock(ctx) {
  const { clock: data } = ctx.stats;
  const peak = Math.max(...data.grid.flat());
  const cells = data.grid.map((row, day) =>
    row.map((count, hour) => {
      const cell = h('span', { class: 'cell' });
      cell.style.setProperty('--v', String(peak ? count / peak : 0));
      cell.dataset.day = DAYS[day];
      cell.dataset.hour = String(hour);
      return cell;
    }),
  );
  return shell(
    'clock', ctx,
    title('clock', data.label),
    h('div', { class: 'heatmap', role: 'img', 'aria-label': `Activity by day and hour. ${data.label}` }, cells),
    h('p', { class: 'lead' }, [h('span', { 'data-stat': 'clock.afterMidnightShare', 'data-format': 'percent' }, fmtPercent(data.afterMidnightShare)), ' of your activity landed between midnight and 5am.']),
  );
}

function day(ctx) {
  const { day: data } = ctx.stats.moments;
  return shell(
    'day', ctx,
    title('day', `${data.label}.`),
    h('p', { class: 'lead' }, [stat('moments.day.commits', data.commits), ' commits. ', stat('moments.day.lines', data.lines), ' lines.']),
    h('p', { class: 'lead' }, `You started at ${data.started} and stopped at ${data.stopped}.`),
    narrated(ctx, 'day'),
  );
}

function stack(ctx) {
  const { stack: data } = ctx.stats;
  const top = Math.max(...data.languages.map((l) => l.lines), 1);
  return shell(
    'stack', ctx,
    title('stack', 'Your stack'),
    h('ul', { class: 'languages' }, data.languages.map((language) => {
      const bar = h('span', { class: 'bar' });
      bar.style.setProperty('--width', `${(language.lines / top) * 100}%`);
      return h('li', {}, h('span', { class: 'row-name' }, `${language.name} · ${fmt(language.lines)} lines`), h('span', { class: 'track', 'aria-hidden': 'true' }, bar));
    })),
    h('p', { class: 'lead' }, [stat('stack.repos', data.repos), ' repositories']),
    // Repository names stay in this private view: the story card never carries them.
    h('ol', { class: 'repos' }, data.topRepos.map((repo) => h('li', {}, `${repo.name} — ${fmt(repo.yours)} yours, ${fmt(repo.withClaude)} with Claude`))),
  );
}

function toolbox(ctx) {
  const { toolbox: t } = ctx.stats;
  return shell(
    'toolbox', ctx,
    title('toolbox', "Claude's toolbox"),
    h('p', { class: 'lead' }, [
      'Claude edited ', stat('toolbox.filesEdited', t.filesEdited), ' files, ran ', stat('toolbox.commandsRun', t.commandsRun),
      ' commands, and read ', stat('toolbox.filesRead', t.filesRead), " files so you didn't have to.",
    ]),
    t.topSkills.length ? h('p', { class: 'note' }, `Skills: ${t.topSkills.map((s) => `${s.name} (${fmt(s.count)})`).join(', ')}`) : null,
    t.topMcpServers.length ? h('p', { class: 'note' }, `MCP: ${t.topMcpServers.map((s) => `${s.name} (${fmt(s.count)})`).join(', ')}`) : null,
  );
}

function relationship(ctx) {
  const { relationship: r } = ctx.stats;
  const hero = heroLine(ctx.stats);
  const small = [
    ['corrections', 'you pushed back'],
    ['please', 'you said please'],
    ['thanks', 'you said thanks'],
    ['interrupts', 'you hit Esc'],
  ]
    .filter(([key]) => r[key] !== undefined)
    .map(([key, label]) => h('li', {}, [stat(`relationship.${key}`, r[key]), ` ${r[key] === 1 ? 'time' : 'times'} ${label}`]));
  return shell(
    'relationship', ctx,
    title('relationship', 'The relationship'),
    hero ? h('div', { class: 'hero', 'data-hero': hero.kind }, hero.lines.map((line) => h('p', { class: 'hero-line' }, line))) : null,
    h('ul', { class: 'small-stats' }, small),
    narrated(ctx, 'relationship'),
  );
}

function saga(ctx) {
  const data = ctx.stats.moments.saga;
  const facts = data.kind === 'session'
    ? [`${data.label} · ${fmt(data.prompts)} prompts · ${fmt(data.corrections)} corrections${data.hours ? ` · ${data.hours} hours` : ''}`, data.project ? `Project: ${data.project}` : null]
    : [`${data.label} · ${fmt(data.commits)} fix commits`];
  return shell(
    'saga', ctx,
    title('saga', 'The saga'),
    facts.map((line) => (line ? h('p', { class: 'lead' }, line) : null)),
    data.opening ? h('blockquote', { class: 'quote' }, data.opening) : null,
    narrated(ctx, 'saga'),
  );
}

function bill(ctx) {
  const { bill: data } = ctx.stats;
  const multiple = planMultiple(data, ctx.prefs.planPrice);
  const result = h('p', { class: 'lead', 'data-plan-result': '' }, multiple ? `${multiple.multiple}× your plan (over ${multiple.months} month${multiple.months === 1 ? '' : 's'})` : '');
  const input = h('input', { id: 'plan-price', type: 'number', min: '0', step: '1', inputmode: 'decimal', value: ctx.prefs.planPrice ?? '' });
  const form = h('form', {
    class: 'plan-form',
    onsubmit: async (event) => {
      event.preventDefault();
      const price = Number(input.value);
      if (!(price > 0)) return;
      const saved = await ctx.savePlanPrice(price);
      const next = planMultiple(data, saved);
      result.textContent = next ? `${next.multiple}× your plan (over ${next.months} month${next.months === 1 ? '' : 's'})` : '';
    },
  }, h('label', { for: 'plan-price' }, 'Your monthly plan price in dollars (optional)'), input, h('button', { type: 'submit' }, 'Show the multiple'));
  return shell(
    'bill', ctx,
    title('bill', 'The bill'),
    stat('bill.usd', data.usd, 'usd'),
    h('p', { class: 'lead' }, 'of API-equivalent work'),
    h('p', { class: 'note' }, `At public API prices checked ${data.pricesChecked}, from the sessions still on this machine.`),
    form,
    result,
  );
}

function archetype(ctx) {
  const { archetype: a } = ctx.stats;
  return shell(
    'archetype', ctx,
    title('archetype', 'Your archetype'),
    h('p', { class: 'archetype-name' }, a.name),
    a.hint ? h('p', { class: 'lead' }, `with a hint of ${a.hint.name.replace(/^The /, '')}`) : null,
    h('ul', { class: 'evidence' }, a.evidence.map((item) => h('li', {}, [h('strong', {}, String(item.value)), ` ${item.label}`]))),
  );
}

function achievements(ctx) {
  const { unlocked, locked, total, everyday = [] } = ctx.stats.achievements;
  // Each earned badge says what was done, with the person's own number.
  const earned = (badge, kind) => h('li', { class: `badge unlocked ${kind}` }, [h('strong', {}, badge.name), h('span', { class: 'proof' }, badge.proof)]);
  // A light year is topped up with everyday badges, so there is always something to show.
  const filler = everyday.slice(0, Math.max(0, 3 - unlocked.length));
  return shell(
    'achievements', ctx,
    title('achievements', `${unlocked.length} of ${total} achievements`),
    h('ul', { class: 'badges' }, [
      ...unlocked.slice(0, 6).map((badge) => earned(badge, 'rare')),
      ...filler.map((badge) => earned(badge, 'everyday')),
      ...locked.slice(0, Math.max(0, 6 - unlocked.length - filler.length)).map((badge) => h('li', { class: 'badge locked' }, [h('strong', {}, '???'), ` ${badge.hint}`])),
    ]),
  );
}

function review(ctx) {
  return shell(
    'review', ctx,
    title('review', MODES[ctx.mode].document),
    narrated(ctx, 'review'),
    h('p', { class: 'stamp', 'data-stamp': '' }, MODES[ctx.mode].stamp),
  );
}

function nextYear(ctx) {
  const { repeatedPrompts, unusedFeatures } = ctx.stats.nextYear;
  return shell(
    'next-year', ctx,
    title('next-year', 'Your 2027'),
    repeatedPrompts.length ? h('p', { class: 'lead' }, `You typed the same prompt ${repeatedPrompts[0].count} times. That is a skill waiting to happen.`) : null,
    unusedFeatures.length ? h('p', { class: 'lead' }, `Not used yet: ${unusedFeatures.join(', ')}.`) : null,
    narrated(ctx, 'next-year'),
    retentionControl(ctx),
  );
}

function note(ctx) {
  return shell('note', ctx, title('note', 'A note from Claude'), narrated(ctx, 'note'), h('p', { class: 'signature' }, '— Claude'));
}

function nudge(ctx) {
  return shell(
    'nudge', ctx,
    title('nudge', "You're early."),
    h('p', { class: 'lead' }, 'Run this again in a few weeks, and again next year. Your review gets better the more we work together.'),
  );
}

function share(ctx) {
  return shell('share', ctx, title('share', 'Your story card'), buildShare(ctx));
}

export const BUILDERS = {
  receipt, headline, clock, day, stack, toolbox, relationship, saga, bill, archetype, achievements, review,
  'next-year': nextYear, note, nudge, share,
};

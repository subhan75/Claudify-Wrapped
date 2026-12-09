// "Make 2027 complete": keeps Claude Code's saved sessions for 400 days, so next year's review
// can see the whole year. It changes one line of Claude Code's settings, and only after the person
// has read exactly what will change and said yes.

import { h } from './dom.js';

const problems = {
  'invalid-json': 'Your settings file is not valid JSON, so I will not touch it. Fix it first, then try again.',
  'not-an-object': 'Your settings file is not in the shape I expected, so I will not touch it.',
  'unexpected-value': 'The cleanupPeriodDays setting is not a number, so I will not touch it.',
  unreadable: 'I could not read your settings file, so I will not touch it.',
};

export function retentionControl(ctx) {
  if (!ctx.features?.retention) return null;

  const status = h('p', { class: 'note', role: 'status', 'data-retention-status': '' });
  const dialog = h('dialog', { class: 'consent', 'data-retention-dialog': '', 'aria-labelledby': 'consent-title' });

  async function ask() {
    status.textContent = '';
    let info;
    try {
      info = await ctx.api('/api/retention');
    } catch {
      status.textContent = 'I could not look at your settings.';
      return;
    }
    if (info.problem) {
      status.textContent = problems[info.problem];
      return;
    }
    if (info.current >= info.target) {
      status.textContent = `Already set: Claude Code keeps your sessions for ${info.current} days. Nothing to change.`;
      return;
    }
    const was = info.explicit ? `"cleanupPeriodDays": ${info.current}` : `(not set, so Claude Code uses ${info.current})`;
    dialog.replaceChildren(
      h('h3', { id: 'consent-title' }, `Keep your sessions for ${info.target} days?`),
      h('p', {}, `Claude Code deletes saved sessions older than ${info.current} days. This changes that to ${info.target}, so next year's review can see the whole year.`),
      h('p', {}, 'This is the only change, in this file:'),
      h('pre', { class: 'diff', 'data-diff': '' }, `${info.file}\n- ${was}\n+ "cleanupPeriodDays": ${info.target}`),
      h('p', { class: 'note' }, info.exists
        ? 'Everything else in the file stays exactly as it is. A copy of the original is kept in your wrapped folder first.'
        : 'The file does not exist yet, so it will be created with just that one line.'),
      h('p', { class: 'note' }, 'Your old conversations can contain private information. They will stay on this computer for longer.'),
      h('div', { class: 'actions' },
        h('button', { type: 'button', 'data-cancel': '', onclick: () => dialog.close() }, 'Cancel'),
        h('button', { type: 'button', class: 'primary', 'data-confirm': '', onclick: () => change(info) }, 'Make the change')),
    );
    dialog.showModal();
  }

  async function change(info) {
    dialog.close();
    try {
      const result = await ctx.api('/api/retention', { method: 'POST', body: JSON.stringify({ confirm: true }) });
      status.textContent = result.changed
        ? `Done. Claude Code will now keep your sessions for ${result.to} days.`
        : `Already set to ${result.current} days. Nothing was changed.`;
    } catch {
      status.textContent = `That did not work, so nothing was changed. Your setting is still ${info.current} days.`;
    }
  }

  return h(
    'div', { class: 'retention' },
    h('button', { type: 'button', 'aria-haspopup': 'dialog', onclick: ask }, 'Make 2027 complete'),
    h('p', { class: 'note' }, 'Keeps your sessions for 400 days, so next year starts with the whole picture. You will see exactly what changes first.'),
    status,
    dialog,
  );
}

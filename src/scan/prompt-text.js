// Turns the raw text of a "user" entry into what the person actually typed.

// Blocks that Claude Code or an editor adds around a prompt.
const INJECTED = [
  'ide_opened_file',
  'ide_selection',
  'browser_instruction',
  'system-reminder',
  'local-command-caveat',
  'local-command-stdout',
  'local-command-stderr',
  'task-notification',
];

const block = (tag) => new RegExp(`<${tag}\\b[^>]*>[\\s\\S]*?</${tag}\\b[^>]*>`, 'g');
const INJECTED_BLOCKS = INJECTED.map(block);
const PASTED_BLOCK = block('pasted_content');
const PASTE_PLACEHOLDER = /\[(Pasted text|Image) #\d+[^\]]*\]/g;

export const INTERRUPT_PREFIX = '[Request interrupted by user';

/** Returns the typed words and whether something was pasted alongside them. */
export function cleanPrompt(raw) {
  let text = raw;
  for (const pattern of INJECTED_BLOCKS) text = text.replace(pattern, ' ');
  const withoutPastes = text.replace(PASTED_BLOCK, ' ').replace(PASTE_PLACEHOLDER, ' ');
  return { text: withoutPastes.trim(), hasPaste: withoutPastes !== text };
}

/** "/name args" for a slash command entry, or null. */
export function slashCommand(raw) {
  const name = raw.match(/<command-name>([\s\S]*?)<\/command-name>/);
  if (!name) return null;
  const args = raw.match(/<command-args>([\s\S]*?)<\/command-args>/);
  return `/${name[1].trim().replace(/^\//, '')} ${args ? args[1].trim() : ''}`.trim();
}

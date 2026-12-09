import os from 'node:os';
import path from 'node:path';

/** Directory holding Claude Code's local data. CLAUDE_CONFIG_DIR wins over ~/.claude. */
export function resolveConfigDir(env = process.env) {
  if (env.CLAUDE_CONFIG_DIR) return path.resolve(env.CLAUDE_CONFIG_DIR);
  return path.join(os.homedir(), '.claude');
}

import { spawn } from 'node:child_process';
import path from 'node:path';

/**
 * Shows a saved file in the system's file manager. The path is always one the server built itself
 * from a fixed folder and a fixed name: nothing the page sends ever reaches a command.
 */
export function revealFile(file) {
  const target = path.resolve(file);
  const [command, args] =
    process.platform === 'win32' ? ['explorer.exe', [`/select,${target}`]]
      : process.platform === 'darwin' ? ['open', ['-R', target]]
        : ['xdg-open', [path.dirname(target)]];
  const child = spawn(command, args, { stdio: 'ignore', detached: true, windowsHide: false });
  child.on('error', () => {}); // no file manager: the path is shown on screen anyway
  child.unref();
}

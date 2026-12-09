import { spawn } from 'node:child_process';

// Only the address of our own server is ever opened: no user-derived text reaches a shell.
const OWN_ADDRESS = /^http:\/\/127\.0\.0\.1:\d{1,5}\/#[0-9a-f]{48}$/;

export function openBrowser(url) {
  if (!OWN_ADDRESS.test(url)) throw new Error('Refusing to open an address that is not our own server');
  const [command, args] =
    process.platform === 'win32' ? ['cmd', ['/c', 'start', '', url]]
      : process.platform === 'darwin' ? ['open', [url]]
        : ['xdg-open', [url]];
  const child = spawn(command, args, { stdio: 'ignore', detached: true, windowsHide: true });
  child.on('error', () => {}); // no browser found: the address is printed anyway
  child.unref();
}

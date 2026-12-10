import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { startServer } from '../../src/server/index.js';
import { makeHome } from './temp.js';

/**
 * Real Chrome (or Edge on a PC without it). Nothing is downloaded.
 * The test runner points HOME at a throwaway folder, which Chrome cannot start with on Windows,
 * so the browser process gets the real one. It still uses its own temporary profile.
 */
export async function launchBrowser() {
  const home = os.userInfo().homedir;
  const env = { ...process.env, HOME: home, USERPROFILE: home };
  const failures = [];
  for (const channel of ['chrome', 'msedge']) {
    try {
      return await chromium.launch({ channel, headless: true, env });
    } catch (error) {
      failures.push(`${channel}: ${error.message.split('\n')[0]}`);
    }
  }
  throw new Error(`These tests need Google Chrome or Microsoft Edge installed. ${failures.join('; ')}`);
}

/**
 * Opens the deck for some stats. Collects everything that would be a problem:
 * console errors, page errors, failed or rejected requests, and every address requested.
 */
export async function openDeck(t, browser, stats, { mode = 'celebrate', viewport = { width: 1280, height: 800 }, reducedMotion = 'reduce', url, serverOptions = {} } = {}) {
  const outDir = path.join(makeHome(t), 'wrapped');
  // "Show in folder" is recorded, never run: tests must not open windows on the developer's screen.
  const revealed = [];
  const server = await startServer({ stats, mode, outDir, reveal: (file) => revealed.push(file), ...serverOptions });
  t.after(() => server.close());
  const context = await browser.newContext({ viewport, reducedMotion });
  t.after(() => context.close());
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: server.origin });
  // LinkedIn is never contacted: the page it would open is a stand-in.
  await context.route('https://www.linkedin.com/**', (route) => route.fulfill({ status: 200, contentType: 'text/html', body: '<title>composer</title>' }));
  const page = await context.newPage();

  const problems = [];
  const requests = [];
  page.on('console', (message) => {
    if (['error', 'warning'].includes(message.type())) problems.push(`console ${message.type()}: ${message.text()}`);
  });
  page.on('pageerror', (error) => problems.push(`page error: ${error.message}`));
  page.on('requestfailed', (request) => problems.push(`request failed: ${request.url()}`));
  page.on('response', (response) => {
    if (response.status() >= 400) problems.push(`HTTP ${response.status()}: ${response.url()}`);
  });
  page.on('request', (request) => requests.push(request.url()));

  await page.goto(url === undefined ? server.url : url(server));
  return { page, server, outDir, problems, requests, revealed, context };
}

/** Leaves the start screen and returns the ids of the slides, in the order they were shown. */
export async function clickThrough(page) {
  await page.getByRole('button', { name: 'Read the full review' }).click();
  const seen = [];
  for (;;) {
    seen.push(await page.locator('section[data-slide]:not([hidden])').getAttribute('data-slide'));
    const next = page.getByRole('button', { name: 'Next slide' });
    if (await next.isDisabled()) return seen;
    await next.click();
  }
}

export const valueAt = (object, dotted) => dotted.split('.').reduce((value, key) => value?.[key], object);

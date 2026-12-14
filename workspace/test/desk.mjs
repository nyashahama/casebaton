// Browser checks for the desk on the fictional shift: run with CHROME_BIN set, or `make test-staff-browser`.
// Each check opens fresh pages, so recorded actions never leak from one check into the next.
// node workspace/test/desk.mjs [check ...] runs only the named checks, e.g. `journey keys`.
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { chromium } from '../../staffweb/node_modules/playwright-core/index.mjs';
import { checkJourney } from './desk/journey.mjs';
import { checkRoles } from './desk/roles.mjs';
import { checkLinks } from './desk/links.mjs';
import { checkKeys } from './desk/keys.mjs';
import { checkCalendar } from './desk/calendar.mjs';
import { checkCoverage } from './desk/coverage.mjs';

process.chdir(fileURLToPath(new URL('..', import.meta.url)));
if (!process.env.CHROME_BIN) throw new Error('Set CHROME_BIN to the local Chrome or Chromium executable.');
const checks = { journey: checkJourney, roles: checkRoles, keys: checkKeys, calendar: checkCalendar, coverage: checkCoverage, links: checkLinks };
const chosen = process.argv.length > 2 ? process.argv.slice(2) : Object.keys(checks);
const cacheDir = await mkdtemp(join(tmpdir(), 'casebaton-desk-'));

let server, browser;
try {
  server = await createServer({ cacheDir, logLevel: 'error', server: { host: '127.0.0.1', port: 0 } });
  await server.listen();
  const base = server.resolvedUrls.local[0].replace(/\/$/, '');
  browser = await chromium.launch({ executablePath: process.env.CHROME_BIN, args: ['--disable-dev-shm-usage'] });
  const desk = deskPages(browser, base);
  for (const name of chosen) {
    if (!checks[name]) throw new Error(`Unknown check ${name}. Choose from ${Object.keys(checks).join(', ')}.`);
    await checks[name](desk);
  }
} finally {
  await browser?.close();
  await server?.close();
  await rm(cacheDir, { recursive: true, force: true });
}

/**
 * Opens desk pages on a clean shift. A page fails its check on any script error, React warning or
 * request that leaves the workspace server.
 */
function deskPages(browser, base) {
  return {
    base,
    async open(path = '/clerk', { width = 1440, height = 940, ...options } = {}) {
      const page = await browser.newPage({
        viewport: { width, height }, reducedMotion: 'reduce', isMobile: width < 700, hasTouch: width < 700, ...options,
      });
      const faults = [];
      page.on('pageerror', (error) => faults.push(error.message));
      page.on('console', (message) => { if (message.type() === 'error') faults.push(message.text().slice(0, 200)); });
      page.on('request', (request) => { if (!request.url().startsWith(base) && !request.url().startsWith('data:')) faults.push(request.url()); });
      page.setDefaultTimeout(8000);
      page.faults = faults;
      page.start = async (to = path) => {
        await page.goto(base + to);
        await page.evaluate(() => { sessionStorage.clear(); localStorage.clear(); });
        await page.goto(base + to);
        // The screens load after the entry module, so wait for the page itself, then its fonts.
        await page.locator('main').first().waitFor();
        await page.evaluate(() => document.fonts.ready);
      };
      await page.start();
      return page;
    },
  };
}

import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
const lib = await import(process.env.PLAYWRIGHT_CORE || 'playwright-core');
export const engine = process.env.ENGINE || 'chromium';
export const launch = () =>
  lib[engine].launch(
    engine === 'chromium'
      ? { executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--disable-dev-shm-usage'] }
      : {},
  );
export const root = resolve(process.env.DESIGN || '..');
export const url = pathToFileURL(resolve(root, 'CaseBaton.html')).href;
export async function isolated(browser, options) {
  // WebKit's emulated offline flag blocks file: URLs too. Abort HTTP/S and audit requests on every engine.
  const page = await browser.newPage({ offline: engine !== 'webkit', ...options });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message.slice(0, 150)));
  await page.route(/^https?:/i, (r) => {
    errors.push(r.request().url().slice(0, 125));
    return r.abort();
  });
  page.setDefaultTimeout(6400);
  page.setDefaultNavigationTimeout(16000);
  return {
    page,
    errors,
    done: async () => {
      await page.close();
      assert.deepEqual(errors, []);
    },
  };
}
export const frames = async (page) =>
  page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));

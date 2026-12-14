import { resolve } from 'node:path';
const { chromium } = await import(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const root = resolve(process.env.DESIGN || '..');
const chrome = () =>
  chromium.launch({
    executablePath: process.env.CHROME || '/usr/bin/google-chrome',
    args: ['--disable-dev-shm-usage'],
  });
import { pathToFileURL } from 'node:url';
import fs from 'node:fs';
import assert from 'node:assert/strict';
const chromeBrowser = await chrome();
const inputs = [];
const kit = root + '/repository';
const md = fs.readFileSync(kit + '/README.md', 'utf8');
try {
  for (const width of [320, 390, 600, 601, 920, 1440]) {
    const p = await chromeBrowser.newPage({
      viewport: { width, height: width < 700 ? 844 : 1024 },
      deviceScaleFactor: width <= 600 ? 1 : 0.77,
      colorScheme: width === 320 ? 'dark' : 'light',
    });
    const connections = [],
      errors = [];
    p.on('pageerror', (error) => errors.push(error.message.slice(0, 136)));
    await p.route(/^https?:/, (r) => {
      connections.push(r.request().url());
      return r.abort();
    });
    await p.context().setOffline(true);
    p.setDefaultTimeout(4200);
    await p.goto(pathToFileURL(root + '/GitHub.html').href);
    const details = await p.evaluate(async () => {
      const pictures = [...document.images];
      await Promise.all(pictures.map((im) => im.decode()));
      const numbers = pictures.map((im) => im.naturalWidth);
      return {
        numbers,
        missing: pictures.filter((im) => !im.alt).length,
        viewport: document.documentElement.scrollWidth,
        title: document.querySelector('h1 img')?.alt,
        links: [...document.querySelectorAll('main a')].filter(
          (a) => !/^https?:/.test(a.href) && !document.querySelector(a.hash),
        ).length,
      };
    });
    assert.deepEqual(details.numbers, width <= 600 ? [800, 390, 390, 1280] : [1660, 1440, 1440, 1280]);
    assert.equal(details.missing, 0);
    assert.equal(details.viewport, width);
    assert.match(details.title, /CaseBaton/);
    assert.equal(details.links, 0);
    inputs.push([width, details.numbers]);
    if ([390, 1440].includes(width)) {
      const name = width === 390 ? 'phone' : 'desktop';
      await p.screenshot({ path: root + '/review/github-' + name + '.png' });
      await p.locator('[data-switch]').click();
      assert.equal(await p.locator('html').getAttribute('data-theme'), 'dark');
      await p.screenshot({ path: root + '/review/github-' + name + '-dark.png' });
      await p.locator('main a[href="#watch"]').click();
      await p.waitForFunction(
        () =>
          document.querySelector('video').currentTime > 0 &&
          document.querySelector('video').textTracks[0].cues.length === 15,
      );
      await p.keyboard.press('Escape');
      await p.waitForFunction(() => document.querySelector('video').paused);
      await p.locator('main a[href="#transcript"]').click();
      await p.locator('#transcript[open]').waitFor();
      assert.equal(await p.locator('#transcript h2').count(), 9);
      await p.keyboard.press('Escape');
      const credits = p.getByRole('link', { name: 'Media credits', exact: true });
      assert.equal(await credits.getAttribute('href'), '#credits', 'Proposed media credits open locally');
      await credits.click();
      const sheet = p.locator('#credits[open]');
      assert.match(await sheet.innerText(), /ISC License/);
      const cueLink = sheet.getByRole('link', { name: 'English captions' });
      const [cueFile] = await Promise.all([p.waitForEvent('download'), cueLink.click()]);
      assert.ok(
        fs.readFileSync(await cueFile.path()).equals(fs.readFileSync(kit + '/.github/media/overview.vtt')),
      );
      const scriptLink = sheet.locator('a[href="#transcript"]');
      await scriptLink.click();
      await p.locator('#transcript[open]').waitFor();
      await p.keyboard.press('Escape');
      await p.waitForFunction(() => document.activeElement.closest('dialog')?.id === 'credits');
      await p.keyboard.press('Escape');
      await p.waitForFunction(() => document.activeElement.getAttribute('href') === '#credits');
      await p.locator('a[href="#run-the-full-application"]').click();
      await p.waitForFunction(
        () => document.querySelector('#run-the-full-application').getBoundingClientRect().y < 18,
      );
      const [download] = await Promise.all([
        p.waitForEvent('download'),
        p.locator('.top a[download]').click(),
      ]);
      assert.equal(fs.readFileSync(await download.path(), 'utf8'), md);
    }
    assert.deepEqual(errors, []);
    assert.deepEqual(connections, []);
    await p.close();
  }
  assert.ok(fs.statSync(kit + '/social-preview.jpg').size < 1024 * 1024);
  console.log(
    'GitHub preview: six widths, two colour schemes, code-section anchor, responsive image sources, playback, captions, credits, transcript and a byte-identical README download',
    JSON.stringify(inputs),
  );
} finally {
  await chromeBrowser.close();
}

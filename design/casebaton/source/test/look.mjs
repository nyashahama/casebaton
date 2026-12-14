import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
const { chromium } = await import(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const browser = await chromium.launch({
  executablePath: process.env.CHROME || '/usr/bin/google-chrome',
  args: ['--disable-dev-shm-usage'],
});
const target = pathToFileURL(resolve(process.env.DESIGN || '..', 'CaseBaton.html')).href;
try {
  for (let spec of process.argv.slice(2)) {
    const [key, w = '1440', hh = '954', scale = '.76', route = '/', selector = 'body', action] =
      spec.split('|');
    const page = await browser.newPage({
      viewport: { width: +w, height: +hh },
      deviceScaleFactor: +scale,
      reducedMotion: 'reduce',
      offline: true,
    });
    page.setDefaultTimeout(3600);
    page.on('pageerror', (e) => console.log('error', e.message.slice(0, 140)));
    page.on('console', (e) => {
      if (e.type() === 'error') console.log('console', e.text().slice(0, 148));
    });
    await page.goto(target + '#' + route);
    await page.evaluate(() => document.fonts.ready);
    if (action) for (const q of action.split(',')) await page.locator(q).first().click();
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    console.log(
      key,
      await page.evaluate(() =>
        [
          'page',
          document.documentElement.scrollWidth,
          document.body.scrollHeight,
          ...['.intro h1', '.week', '.side', '.shell', '.appt-label', '.desk-main', '.appointment'].map(
            (s) => {
              const rect = document.querySelector(s)?.getBoundingClientRect();
              return rect ? [s, ...[rect.x, rect.y, rect.width, rect.height].map(Math.round)].join(' ') : '';
            },
          ),
        ].join(' '),
      ),
    );
    if (selector === 'top') await page.screenshot({ path: key + '.png' });
    else if (selector === 'body') await page.screenshot({ path: key + '.png', fullPage: true });
    else
      await page
        .locator(selector)
        .first()
        .screenshot({ path: key + '.png' });
    await page.close();
  }
} finally {
  await browser.close();
}

import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
const { chromium } = await import(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const b = await chromium.launch({
  executablePath: process.env.CHROME || '/usr/bin/google-chrome',
  args: ['--disable-dev-shm-usage'],
});
try {
  for (const width of [1366, 390]) {
    const page = await b.newPage({
      viewport: { width, height: 950 },
      deviceScaleFactor: width > 500 ? 0.52 : 1,
      reducedMotion: 'reduce',
    });
    await page.goto(pathToFileURL(resolve(process.env.DESIGN || '..', 'CaseBaton.html')).href);
    await page.evaluate(() => document.fonts.ready);
    let slides = [];
    for (let group = 0; group < 3; group++) {
      await page.locator('[data-team="' + group + '"]').click();
      await page.waitForSelector('[data-team="' + group + '"][aria-pressed=true]');
      const roles = await page.locator('[data-role]').evaluateAll((els) => els.map((el) => el.dataset.role));
      for (const role of roles) {
        await page.locator('[data-role="' + role + '"]').click();
        const locator = page.locator('[data-scene="' + role + '"]:not([aria-hidden="true"]) .visual');
        await locator.scrollIntoViewIfNeeded();
        const snap = await locator.screenshot();
        slides.push(snap.toString('base64'));
      }
    }
    const sheet = await b.newPage({ viewport: { width: 1020, height: 740 } });
    await sheet.setContent(
      '<style>body{display:grid;align-content:start;grid-template-columns:repeat(3,1fr);gap:6px;margin:10px;background:#fff}img{width:100%}</style>' +
        slides.map((s) => '<img src="data:image/png;base64,' + s + '">').join(''),
    );
    await sheet.screenshot({
      path: 'roles-all-' + width + '.png',
      clip: { x: 0, y: 0, width: 1020, height: width > 500 ? 497 : 738 },
    });
    await sheet.close();
    await page.close();
  }
} finally {
  await b.close();
}

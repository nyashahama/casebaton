import fs from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const { chromium } = await import(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const out = resolve(process.env.DESIGN || '..');
for (const f of ['.github', '.github/media']) fs.mkdirSync(out + '/repository/' + f, { recursive: true });
const browser = await chromium.launch({
  executablePath: process.env.CHROME || '/usr/bin/google-chrome',
  args: ['--disable-dev-shm-usage'],
});
try {
  for (const [name, target] of [
    ['11-Repository', '.github/casebaton.jpg'],
    ['12-Repository-phone', '.github/casebaton-mobile.jpg'],
    ['13-Social', 'social-preview.jpg'],
  ]) {
    const source = out + '/design/' + name + '.svg';
    const [, w, h] = fs.readFileSync(source, 'utf-8').match(/width="(\d+)" height="(\d+)" viewBox/);
    const p = await browser.newPage({
      viewport: { width: +w, height: +h },
      deviceScaleFactor: 1,
      offline: true,
    });
    await p.goto(pathToFileURL(source).href);
    await p.evaluate(() => document.fonts.ready);
    await p.screenshot({ path: out + '/repository/' + target, type: 'jpeg', quality: 97 });
    await p.close();
  }
} finally {
  await browser.close();
}
for (const f of ['today', 'today-mobile', 'opening', 'opening-mobile'])
  fs.copyFileSync('screen/' + f + '.png', out + '/repository/.github/media/' + f + '.png');

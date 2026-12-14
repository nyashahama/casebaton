import fs from 'node:fs';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';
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
    const source = out + '/identity/drawings/' + name + '.svg';
    const [, w, h] = fs.readFileSync(source, 'utf-8').match(/width="(\d+)" height="(\d+)" viewBox/);
    const p = await browser.newPage({
      viewport: { width: +w, height: +h },
      deviceScaleFactor: 1,
      offline: true,
    });
    await p.setContent(
      '<!doctype html><meta charset="utf-8"><style>body{margin:0}svg{display:block}</style>' +
        fs.readFileSync(source, 'utf8'),
    );
    const bounds = await p.evaluate(async () => {
      await document.fonts.ready;
      return [...document.querySelectorAll('text')]
        .filter((el) => {
          const box = el.getBoundingClientRect();
          return box.top < 0 || box.left < 0 || box.right > innerWidth || box.bottom > innerHeight;
        })
        .map((el) => el.textContent);
    });
    assert.deepEqual(bounds, []);
    await p.screenshot({ path: out + '/repository/' + target, type: 'jpeg', quality: 97 });
    await p.close();
  }
} finally {
  await browser.close();
}
for (const f of ['today', 'today-mobile', 'opening', 'opening-mobile'])
  fs.copyFileSync('screen/' + f + '.png', out + '/repository/.github/media/' + f + '.png');

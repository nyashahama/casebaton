import { launch, isolated, root, frames, engine } from './preview.mjs';
import { readFileSync as read, readdirSync } from 'node:fs';
import assert from 'node:assert/strict';

const browser = await launch();
try {
  const { page, done } = await isolated(browser, {
    viewport: { width: 1440, height: 1170 },
    reducedMotion: 'reduce',
  });
  const svg = async (file) => {
    const raw = read(root + '/' + file, 'utf8');
    await page.setContent(
      '<!doctype html><meta charset="utf-8"><style>body{margin:0}svg{display:block}</style>' + raw,
    );
    await page.evaluate(() => document.fonts.ready);
    await frames(page);
    const valid = await page.evaluate((raw) => {
      const xml = new DOMParser().parseFromString(raw, 'image/svg+xml');
      return xml.querySelector('parsererror')?.textContent.slice(0, 160) || null;
    }, raw);
    assert.equal(valid, null, file);
  };
  for (const mode of ['light', 'dark']) {
    await page.emulateMedia({ colorScheme: mode });
    await svg('assets/casebaton.svg');
    const colors = await page.evaluate(() => [
      getComputedStyle(document.querySelector('path')).stroke,
      getComputedStyle(document.querySelector('rect')).fill,
    ]);
    assert.deepEqual(
      colors,
      [mode === 'dark' ? 'rgb(250, 249, 244)' : 'rgb(9, 54, 46)', 'rgb(255, 91, 40)'],
      mode + ' tab must retain the two contrasting arcs and the orange baton',
    );
  }
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  for (const name of readdirSync(root + '/identity/logo').filter((f) => f.endsWith('.svg'))) {
    await svg('identity/logo/' + name);
    assert.ok(
      await page.evaluate(() => {
        const s = document.querySelector('svg');
        const r = s.getBBox(),
          v = s.viewBox.baseVal;
        return (
          r.width > 0 &&
          r.height > 0 &&
          r.x >= v.x - 0.2 &&
          r.y >= v.y - 0.2 &&
          r.x + r.width <= v.x + v.width + 0.2 &&
          r.y + r.height <= v.y + v.height + 0.2
        );
      }),
      name + ' vector geometry entirely inside viewBox',
    );
  }
  const list = JSON.parse(read('studies/catalogue.json', 'utf8'));
  for (const [i, [item]] of list.entries()) {
    const name = String(i + 1).padStart(2, '0') + '-' + item + '.svg';
    await svg('identity/drawings/' + name);
    const issues = await page.evaluate(() => {
      const s = document.querySelector('svg').getBoundingClientRect();
      return [...document.querySelectorAll('svg text')]
        .filter((t) => {
          const b = t.getBoundingClientRect();
          return b.x < s.x - 1 || b.y < s.y - 1 || b.right > s.right + 1 || b.bottom > s.bottom + 1;
        })
        .map((t) => t.textContent.slice(0, 30));
    });
    assert.deepEqual(issues, [], name + ' contains its labels');
  }
  console.log(engine, 'light and dark favicons, vector bounds and', list.length, 'layered drawings passed.');
  await done();
} finally {
  await browser.close();
}

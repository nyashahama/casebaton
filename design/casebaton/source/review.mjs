import { pathToFileURL } from 'node:url';
import fs from 'node:fs';
const { chromium } = await import(process.env.PLAYWRIGHT_CORE);
const b = await chromium.launch({
  executablePath: '/usr/bin/google-chrome',
  args: ['--disable-dev-shm-usage'],
});
const root = process.env.DESIGN;
for (const arg of process.argv.slice(2)) {
  const [name, scale = '.8'] = arg.split(':');
  const file = root + '/design/' + name + '.svg',
    svg = fs.readFileSync(file, 'utf8'),
    [_, w, h] = svg.match(/width="(\d+)" height="(\d+)" viewBox/);
  const p = await b.newPage({ viewport: { width: +w, height: +h }, deviceScaleFactor: +scale });
  await p.goto(pathToFileURL(file).href);
  if (await p.locator('parsererror').count()) throw new Error('Invalid XML in ' + name);
  await p.evaluate(() => document.fonts.ready);
  const dimensions = await p.evaluate(() => {
    const all = Array.from(document.querySelectorAll('text')).map((t) => {
      const r = t.getBoundingClientRect();
      return { s: t.textContent, x: r.x, w: r.width, h: r.height, y: r.y };
    });
    let errors = [];
    for (const [idx, v] of all.entries()) {
      if (v.x < -0.5 || v.x + v.w > innerWidth + 1 || v.y < -0.5 || v.y + v.h > innerHeight + 0.5)
        errors.push(['edge', v.s]);
      for (const other of all.slice(idx + 1)) {
        if (
          Math.min(v.x + v.w, other.x + other.w) - Math.max(v.x, other.x) > 4 &&
          Math.min(v.y + v.h, other.y + other.h) - Math.max(v.y, other.y) > 5
        )
          errors.push([v.s, other.s]);
      }
    }
    return [document.fonts.size, errors, all.filter((v) => v.h > 40).map((v) => [v.s, Math.round(v.w)])];
  });
  console.log(name, JSON.stringify(dimensions).slice(0, 450));
  await p.screenshot({ path: root + '/review/' + name + '.png' });
  await p.close();
}
await b.close();

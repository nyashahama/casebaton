import { resolve, extname, sep } from 'node:path';
import { readFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { once } from 'node:events';
import assert from 'node:assert/strict';
const { chromium } = await import(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const dist = resolve(process.argv[2] || 'demo-dist'),
  out = resolve(process.argv[3] || 'screen');
const screens = {
  today: '/clerk',
  sessions: '/clerk/lists?session=mon',
  booking: '/booker',
  finance: '/finance',
  audit: '/admin/audit',
  report: '/manager/reports',
  manager: '/manager/releases',
  practice: '/practice',
  surgeon: '/surgeon',
  anaesthetist: '/anaesthetist',
  pharmacy: '/pharmacy',
  opening: '/clerk/openings/O-1',
};
const types = {
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.woff2': 'font/woff2',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.html': 'text/html',
};
const server = createServer((request, response) => {
  const url = new URL(request.url, 'http://127.0.0.1');
  if (url.pathname.startsWith('/api/')) {
    response.writeHead(403).end();
    return;
  }
  let file = resolve(dist, '.' + url.pathname);
  if (!file.startsWith(dist + sep) || !existsSync(file)) file = resolve(dist, 'index.html');
  response.writeHead(200, { 'Content-Type': types[extname(file)] || 'application/octet-stream' });
  response.end(readFileSync(file));
});
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const origin = 'http://127.0.0.1:' + server.address().port;
const b = await chromium.launch({
  executablePath: process.env.CHROME || '/usr/bin/google-chrome',
  args: ['--disable-dev-shm-usage'],
});
const meta = [],
  problems = [];
mkdirSync(out, { recursive: true });
try {
  for (const [width, height] of [
    [1440, 900],
    [390, 738],
  ]) {
    const page = await b.newPage({
      viewport: { width, height },
      reducedMotion: 'reduce',
      timezoneId: 'Africa/Johannesburg',
      locale: 'en-ZA',
    });
    page.setDefaultTimeout(4800);
    page.on('request', (r) => {
      if (!r.url().startsWith(origin) || r.url().includes('/api/')) problems.push(r.url());
    });
    page.on('pageerror', (e) => problems.push(e.message.slice(0, 80)));
    for (const [name, path] of Object.entries(screens)) {
      await page.goto(origin + path);
      await page.waitForSelector('h1');
      await page.evaluate(() => document.fonts.ready);
      const opener = page.getByRole('button', { name: 'Use light appearance' }).first();
      if (await opener.isVisible()) await opener.click();
      await page.waitForFunction(() => document.documentElement.dataset.appearance === 'light');
      await page.mouse.move(4, 3);
      await page.evaluate(() => document.activeElement.blur());
      const info = await page.evaluate(async () => {
        await document.fonts.ready;
        return [
          document.querySelector('h1').textContent,
          document.querySelector('main')?.innerText.slice(0, 90),
          document.documentElement.scrollWidth,
        ];
      });
      assert.ok(
        !/not found|no access|sign in/i.test(info[0]),
        path + ' did not show the fictional workspace',
      );
      const file = name + (width < 600 ? '-mobile' : '') + '.png';
      const buffer = await page.screenshot({ path: resolve(out, file), animations: 'disabled' });
      console.log(file, path, info[0], info[2]);
      meta.push({
        file,
        path,
        width,
        height,
        title: info[0],
        sha256: createHash('sha256').update(buffer).digest('hex'),
      });
    }
    await page.close();
  }
  assert.deepEqual(problems, []);
  writeFileSync(resolve(out, 'captures.json'), JSON.stringify(meta, null, 2) + '\n');
} finally {
  await b.close();
  server.close();
}

import { launch, isolated, frames, url, engine } from './preview.mjs';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
const widths = process.argv.slice(2).map(Number);
const browser = await launch();
const routes = [
  ['/', '.desk'],
  ['/teams/booker/', '[data-scene=booker]:not([aria-hidden=true])'],
  ['/teams/surgeon/', '[data-scene=surgeon]:not([aria-hidden=true])'],
  ['/teams/finance/', '[data-scene=finance]:not([aria-hidden=true])'],
  ['/product/', '.product-stage'],
  ['/pilot/', '.pilot-count'],
  ['/security/', '.access-card'],
  ['/contact/?topic=walkthrough', '[data-plan=walkthrough]'],
  ['/contact/?topic=security', '[data-plan=security]'],
  ['/notes/', '.note-list'],
  ['/notes/the-hospital-owns-the-booking/', 'article.note'],
  ['/notes/when-the-reply-never-comes-back/', 'article.note'],
  ['/notes/a-moved-date-is-not-an-extra-operation/', 'article.note'],
  ['/legal/privacy/', '.note-body'],
  ['/legal/terms/', '.note-body'],
  ['/unknown/', '.missing-page'],
];
const failures = [],
  all = [];
try {
  for (const width of widths.length ? widths : [320, 375, 390, 600, 768, 899, 900, 1024, 1280, 1440, 1920]) {
    const { page: p, done } = await isolated(browser, {
      viewport: { width, height: width < 375 ? 600 : width < 500 ? 844 : 900 },
      reducedMotion: 'reduce',
    });
    await p.goto(url + '#/');
    for (const [path, sel] of routes) {
      if (path !== '/') {
        const prev = p.locator('main').first();
        const ref = await prev.elementHandle();
        await p.evaluate((path) => {
          location.hash = path;
        }, path);
        await p.waitForFunction((el) => !el.isConnected, ref);
        await ref.dispose();
      }
      await p.locator(sel).first().waitFor();
      await p.evaluate(() => document.fonts.ready);
      await frames(p);
      const metrics = await p.evaluate(() => {
        const wp = document.documentElement.scrollWidth;
        const overflow = [],
          outside = [],
          missing = [];
        const active = Array.from(
          document.querySelectorAll(
            'button, .nav-shell a,h1,h2,h3,main b,main select, .go,.receipt strong,.appt-label, .appt-time,.choice span,.date-option,.note > div',
          ),
        );
        for (const n of active) {
          if (!n.offsetWidth || n.closest('[aria-hidden=true],.sr')) continue;
          const ident = (n.className || n.tagName) + ' ' + (n.textContent || '').slice(0, 18);
          const r = n.getBoundingClientRect(),
            cut = n.scrollWidth - n.clientWidth;
          if (
            cut > 3 &&
            n.clientWidth > 0 &&
            n.tagName !== 'SELECT' &&
            getComputedStyle(n).display !== 'inline'
          )
            overflow.push([ident, cut]);
          if (
            (r.left < -2 || r.right > innerWidth + 2) &&
            !n.closest('.screen-tabs') &&
            !n.closest('.swipe') &&
            !n.closest('.visual')
          )
            outside.push([ident, Math.round(r.right)]);
        }
        for (const img of document.images)
          if (!img.alt || (img.complete && !img.naturalWidth)) missing.push([img.alt, !!img.complete]);
        const heading = document.querySelectorAll('main h1').length;
        return { wp, heading, overflow, outside, missing };
      });
      all.push([width, path, metrics]);
      if (
        metrics.wp !== width ||
        metrics.heading !== 1 ||
        metrics.overflow.length ||
        metrics.outside.length ||
        metrics.missing.length
      )
        failures.push([width, path, metrics]);
    }
    await done();
    console.log(
      width,
      engine,
      routes.length + ' routes, issues ' + failures.filter((v) => v[0] === width).length,
    );
  }
} finally {
  await browser.close();
}
writeFileSync('layout-check.json', JSON.stringify({ all, failures }, null, 1));
for (const r of failures.slice(0, 10)) console.log(JSON.stringify(r).slice(0, 240));
assert.ok(!failures.length, failures.length + ' layouts to inspect');

// Browser checks against the built site: `npm run build && npm test`.
// Uses the installed Google Chrome (set CHROME to use another binary) and
// blocks every request that leaves the local server.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { preview } from 'vite';
import { routes } from '../src/routes.ts';

let server, browser, base;
before(async () => {
  server = await preview({
    root: fileURLToPath(new URL('..', import.meta.url)),
    preview: { host: '127.0.0.1', port: 0 },
    logLevel: 'silent',
  });
  base = server.resolvedUrls.local[0].replace(/\/$/, '');
  browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome' });
});
after(async () => {
  await browser?.close();
  await server?.close();
});

async function visit(t, path, width = 1440) {
  const page = await browser.newPage({
    viewport: { width, height: width >= 900 ? 900 : 800 },
    reducedMotion: 'reduce',
  });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.route('**/*', (r) => (r.request().url().startsWith(base) ? r.continue() : r.abort()));
  t.after(async () => {
    await page.close();
    assert.deepEqual(errors, [], `errors on ${path} at ${width}px`);
  });
  const response = await page.goto(base + path);
  assert.equal(response.status(), path === '/404' ? 404 : 200, path);
  await page.waitForFunction(() => window.__casebaton);
  await page.evaluate(() => document.fonts.ready);
  return page;
}

for (const width of [1440, 390]) {
  test(`every page hydrates without errors and fits at ${width}px`, async (t) => {
    for (const route of routes) {
      const page = await visit(t, route.path === '/404' ? '/404.html' : route.path, width);
      assert.equal(await page.locator('h1').count(), 1, `${route.path} has one h1`);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      assert.ok(overflow <= 0, `${route.path} scrolls sideways by ${overflow}px at ${width}px`);
      const broken = await page.evaluate(() =>
        [...document.images].filter((i) => i.complete && i.loading !== 'lazy' && !i.naturalWidth).map((i) => i.src),
      );
      assert.deepEqual(broken, [], `${route.path} has broken images`);
    }
  });

  test(`a visitor can decline, accept, hold and verify the move at ${width}px`, async (t) => {
    const page = await visit(t, '/', width);
    const print = page.getByRole('group', { name: 'Two dates for N.D.' });
    const desk = page.locator('[data-theatre]').first();
    const press = (name) => desk.getByRole('button', { name }).first().click();
    const day = (time) => print.getByRole('button', { name: new RegExp(time) });
    const dates = async (wednesday, monday) => {
      assert.match(await day('10:30').innerText(), wednesday);
      assert.match(await day('08:00').innerText(), monday);
    };
    const owner = () => page.locator('.staff-btn').getAttribute('aria-label');

    await dates(/Booked/, /Open slot/);
    await day('10:30').click();
    assert.match(await page.locator('.popover').innerText(), /keeps the Wednesday/);
    await page.keyboard.press('Escape');
    await page.locator('.popover').waitFor({ state: 'hidden' });

    await press(/CB-035/);
    assert.match(await owner(), /Anele/);
    await press(/Back to list/);
    await press(/Review offer/);
    await press(/Continue to offer/);
    await press(/Declines/);
    await dates(/Booked/, /Open slot/);
    await press(/Try another/);
    await press(/Accepts/);
    await dates(/On hold/, /On hold/);
    assert.match(await owner(), /Sipho/);
    await press(/No hospital reply/);
    assert.match(await desk.innerText(), /Both places stay on hold/);
    await press(/Check again/);
    const callbacks = desk.getByRole('button', { name: /Show callbacks/ });
    for (const name of ['Monday booked', 'Wednesday released', 'Same booking change']) {
      assert.ok(await callbacks.isDisabled(), 'callbacks wait for every check');
      await desk.getByRole('checkbox', { name: new RegExp(name) }).check();
    }
    await callbacks.click();
    await dates(/Released/, /Confirmed/);
    assert.match(await desk.innerText(), /Two patients to call/);
    await press(/Start again/);
    await dates(/Booked/, /Open slot/);
  });
}

test('deep links open the requested view', async (t) => {
  let page = await visit(t, '/product/?view=finance');
  assert.equal(await page.locator('[data-screen="finance"]').getAttribute('aria-pressed'), 'true');
  page = await visit(t, '/product/?view=hold');
  assert.match(await page.locator('.transfer .switcher [aria-pressed="true"]').innerText(), /No reply/);
  page = await visit(t, '/contact/?topic=security');
  assert.match(await page.locator('.agenda h2').innerText(), /Access and privacy/);
  assert.ok(await page.getByRole('radio', { name: /security and privacy review/ }).isChecked());
  page = await visit(t, '/teams/finance/');
  assert.equal(await page.locator('[data-role="finance"]').getAttribute('aria-pressed'), 'true');
});

test('the enquiry form explains what is missing and sends nothing without a destination', async (t) => {
  const page = await visit(t, '/contact/');
  const form = page.locator('#enquiry form');
  await form.getByRole('button', { name: /Request a walkthrough/ }).click();
  assert.match(await form.innerText(), /Enter your name/);
  assert.ok(await page.locator('#name').evaluate((n) => n === document.activeElement));
  await page.fill('#name', 'Test Person');
  await page.fill('#email', 'test@example.org');
  await page.fill('#facility', 'Example Day Hospital');
  await form.getByRole('radio', { name: 'Theatre manager' }).check();
  await form.locator('[name=consent]').check();
  await form.getByRole('button', { name: /Request a walkthrough/ }).click();
  // No endpoint or address is configured in the test build.
  assert.match(await form.innerText(), /can’t send requests yet/);
});

test('without JavaScript the form stays disabled and sends nothing', async () => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto(base + '/contact/');
  assert.ok(await page.locator('#name').isDisabled());
  assert.ok(await page.locator('#enquiry button[type=submit]').isDisabled());
  assert.match(await page.locator('.enquiry-waiting').innerText(), /needs JavaScript/);
  await context.close();
});

test('changing role keeps portraits and the page title in step', async (t) => {
  const page = await visit(t, '/teams/clerk/', 390);
  await page.locator('[data-team="1"]').click(); // Clinical team, so new portraits mount
  await page.waitForFunction(() => document.title.startsWith('Surgeon'));
  assert.equal(new URL(page.url()).pathname, '/teams/surgeon/');
  const empty = await page.evaluate(() =>
    [...document.querySelectorAll('.face')].filter((f) => f.offsetParent && !f.getBoundingClientRect().width).length,
  );
  assert.equal(empty, 0, 'every visible portrait has a size');
});

test('enlarging a screenshot on a phone opens the phone capture', async (t) => {
  const page = await visit(t, '/product/?view=finance', 390);
  await page.getByRole('button', { name: /^Enlarge .* screenshot$/ }).first().click();
  assert.match(await page.locator('dialog img.capture').getAttribute('src'), /-mobile\.webp$/);
});

test('the tour plays with captions', async (t) => {
  const page = await visit(t, '/');
  await page.getByRole('button', { name: 'Watch the tour' }).first().click();
  const video = page.locator('dialog video');
  await video.waitFor();
  assert.equal(await video.locator('track').getAttribute('kind'), 'captions');
  const ok = await video.evaluate((v) => new Promise((done) => {
    if (v.readyState >= 1) return done(true);
    v.addEventListener('loadedmetadata', () => done(true), { once: true });
    v.addEventListener('error', () => done(false), { once: true });
  }));
  assert.ok(ok, 'the film loads');
});

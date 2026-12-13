// Run after building the site and installing the repo's staff browser tools.
import assert from 'node:assert/strict';
import { test, before, after } from 'node:test';
import { fileURLToPath } from 'node:url';
import { preview } from 'vite';
import { chromium } from '../../staffweb/node_modules/playwright-core/index.mjs';

let browser, server;
before(async () => {
  server = await preview({ root: fileURLToPath(new URL('..', import.meta.url)), preview: { host: '127.0.0.1', port: 0 } });
  browser = await chromium.launch({ executablePath: process.env.CHROME_BIN });
});
after(async () => {
  await browser?.close();
  await server?.close();
});

async function visit(t, path, width = 1280) {
  const page = await browser.newPage({ baseURL: server.resolvedUrls.local[0],
    viewport: { width, height: 820 }, reducedMotion: 'reduce' });
  t.after(() => page.close());
  page.setDefaultTimeout(5000);
  await page.goto(path);
  await page.waitForFunction(() => window.__casebaton);
  return page;
}

test('the film starts on request, has captions and stops on Escape', async t => {
  const page = await visit(t, '/');
  const film = page.locator('video');
  const play = page.getByRole('button', { name: /watch the demo/i });
  assert.equal(await play.count(), 1);
  assert.equal(await film.evaluate(v => v.networkState < HTMLMediaElement.NETWORK_LOADING), true);
  await play.click();
  await page.getByRole('dialog').waitFor();
  await page.waitForFunction(() => {
    const v = document.querySelector('video');
    return v.currentTime > 0 && v.textTracks[0]?.cues?.length > 0;
  });
  await page.keyboard.press('Escape');
  await page.getByRole('dialog').waitFor({ state: 'hidden' });
  await page.waitForFunction(() => document.querySelector('video').paused);
  assert.ok(await play.evaluate(el => el === document.activeElement));
});

test('the staff tour changes the screen and explanation together on a phone', async t => {
  const page = await visit(t, '/', 375);
  const group = page.getByRole('group', { name: 'Staff workspaces' });
  const choices = group.getByRole('button');
  assert.ok(await choices.count() >= 4);
  const screen = page.locator('#how-it-works figure img');
  const caption = page.locator('#how-it-works figcaption');
  const images = new Set(), captions = new Set();
  for (const button of await choices.all()) {
    await button.click();
    assert.equal(await button.getAttribute('aria-pressed'), 'true');
    await screen.evaluate(el => el.decode());
    images.add(await screen.evaluate(el => el.currentSrc));
    captions.add(await caption.innerText());
    assert.ok(await page.evaluate(() => document.body.scrollWidth <= innerWidth));
  }
  assert.equal(images.size, await choices.count());
  assert.equal(captions.size, images.size);
});

test('a missing reply holds both places and changes the call guidance', async t => {
  const page = await visit(t, '/product/');
  const guide = page.locator('#verify [role="status"]');
  const missing = page.getByRole('button', { name: 'Reply missing' });
  assert.equal(await missing.count(), 1);
  await missing.click();
  assert.match(await guide.innerText(), /both places|both slots/i);
  assert.doesNotMatch(await guide.innerText(), /confirm Monday/i);
  await page.getByRole('button', { name: 'Both verified' }).click();
  assert.match(await guide.innerText(), /confirm Monday/i);
});

test('a pilot enquiry keeps its topic and prepares an email without claiming delivery', async t => {
  const page = await visit(t, '/pilot/', 390);
  await page.locator('main a[href*="topic=pilot"]').first().click();
  await page.locator('input[value=pilot]:checked').waitFor({ state: 'attached' });
  const form = page.locator('form');
  await form.locator('[type=submit]').click();
  assert.ok(await page.locator('#name').evaluate(el => el === document.activeElement));
  await page.locator('#name').fill('Test Sender');
  await page.locator('#email').fill('sender@example.test');
  await page.locator('#facility').fill('Example & Test');
  await page.locator('input[name=role]').first().check();
  await page.locator('[name=consent]').check();
  await form.locator('[type=submit]').click();
  const link = page.locator('[role=status] a[href^="mailto:"]');
  assert.equal(await link.count(), 1);
  const draft = new URL(await link.getAttribute('href'));
  assert.match(draft.searchParams.get('subject'), /pilot/i);
  assert.match(draft.searchParams.get('body'), /Example & Test/);
  assert.match(draft.searchParams.get('body'), /sender@example.test/);
});

test('a static contact page offers direct email without submitting data to the host', async t => {
  const page = await browser.newPage({ baseURL: server.resolvedUrls.local[0], javaScriptEnabled: false });
  t.after(() => page.close());
  await page.goto('/contact/');
  assert.ok(await page.locator('main a[href^="mailto:"]').isVisible());
  assert.ok(await page.locator('form [type=submit]').isDisabled());
});

test('a menu opened on a phone releases the page when switching to desktop', async t => {
  const page = await visit(t, '/notes/', 390);
  const menu = page.getByRole('button', { name: 'Open menu' });
  await menu.click();
  await page.getByRole('navigation', { name: 'Mobile' }).waitFor();
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.waitForFunction(() => getComputedStyle(document.body).overflowY !== 'hidden');
  await page.setViewportSize({ width: 390, height: 800 });
  await menu.waitFor();
  await menu.click();
  await page.keyboard.press('Escape');
  await menu.waitFor();
  assert.ok(await menu.evaluate(el => el === document.activeElement));
});

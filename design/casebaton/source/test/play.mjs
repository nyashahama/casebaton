import { launch, isolated, url, frames, engine } from './preview.mjs';
import assert from 'node:assert/strict';
const browser = await launch();
try {
  for (const width of process.argv.length > 2 ? process.argv.slice(2).map(Number) : [1440, 390]) {
    const mobile = width < 900;
    const { page: p, done } = await isolated(browser, {
      viewport: { width, height: mobile ? 844 : 910 },
      reducedMotion: 'no-preference',
    });
    await p.goto(url);
    const desk = p.locator('.desk').first();
    const click = (selector) => desk.locator(selector).first().click();
    const ready = (selector) => desk.locator(selector).first().waitFor({ timeout: 7000 });
    const state = (n) => ready('[data-view="' + n + '"]');
    const days = mobile ? '.linked-days button' : '.appointment';
    const date = async (ref, status) => {
      await ready(days + '[data-ref="' + ref + '"][data-state="' + status + '"]');
    };
    await state('opening');
    await ready('.slot-origin');
    await desk.scrollIntoViewIfNeeded();
    await desk.locator('.slot-origin:visible').waitFor({ state: 'hidden', timeout: 4500 });
    await click('.start');
    await ready('.progress-line');
    await state('readiness');
    await click('.start');
    await desk.locator('.progress-line').waitFor({ state: 'detached' });
    assert.match(await desk.locator('.start').innerText(), /Play/);
    await click('.start');
    await state('answer');
    await state('hospital');
    await date('opening', 'held');
    await date('CB-024', 'held');
    await p.waitForFunction(() => document.querySelectorAll('.proof input:checked').length === 3, null, {
      timeout: 8300,
    });
    await state('calls');
    await date('opening', 'booked');
    await date('CB-024', 'released');
    await desk.locator('.progress-line').waitFor({ state: 'detached' });
    await click('.start');
    await state('opening');
    await click(mobile ? '.phone-slot' : '[data-ref=opening]');
    await ready('.popover');
    await desk.locator('.progress-line').waitFor({ state: 'detached' });
    await p.keyboard.press('Escape');
    await click('.main-action');
    await click('.pair-btn .primary');
    await click('.pair-btn .ghost');
    await state('declined');
    await date('opening', 'open');
    await date('CB-024', 'current');
    await click(days + '[data-ref=CB-024]');
    await ready('.popover');
    assert.match(await desk.locator('.popover').innerText(), /Wednesday/);
    await click('.popover button');
    await click('.side .ghost');
    await click('.side .primary');
    await state('hospital');
    await click('.no-reply');
    await state('missing');
    await date('opening', 'held');
    await date('CB-024', 'held');
    await p.locator('.stages button').first().click();
    await state('opening');
    await click('.start');
    await ready('.progress-line');
    await p.locator('footer').scrollIntoViewIfNeeded();
    await p.locator('.progress-line').waitFor({ state: 'detached' });
    await done();
    console.log(
      width,
      engine,
      'opening transition, playback, pause, both dates, stop, replay and interruption passed.',
    );
  }
} finally {
  await browser.close();
}

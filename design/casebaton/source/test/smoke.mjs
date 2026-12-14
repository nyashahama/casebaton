import assert from 'node:assert/strict';
import { launch, isolated, engine, url } from './preview.mjs';
const browser = await launch();
try {
  for (const [width, height] of [
    [1440, 954],
    [390, 844],
  ]) {
    const { page, done } = await isolated(browser, { viewport: { width, height }, reducedMotion: 'reduce' });
    await page.goto(url);
    await page.evaluate(() => document.fonts.ready);
    const desk = page.locator('[data-theatre]').first();
    const click = async (n) => desk.getByRole('button', { name: n }).first().click();
    const state = async (v) => page.waitForSelector('[data-view="' + v + '"]', { state: 'visible' });
    await state('opening');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
    if (width > 900) assert.equal(await desk.locator('.fc-event').count(), 12);
    await click(/CB-035.*F.H./);
    await state('unavailable');
    assert.match(await desk.innerText(), /April/);
    await click(/Back to list/);
    await click(/Review offer/);
    await state('readiness');
    await click(/Continue to offer/);
    await click(/Declines/);
    await state('declined');
    await click(/Try another answer/);
    await click(/Accepts/);
    await state('hospital');
    await click(/No hospital reply/);
    await state('missing');
    await click(/Check again/);
    const action = desk.getByRole('button', { name: /Show callbacks/ });
    assert.ok(await action.isDisabled());
    for (const name of ['Monday booked', 'Wednesday released', 'Same booking change']) {
      await desk.getByRole('checkbox', { name: new RegExp(name) }).check();
    }
    await action.click({ trial: true });
    assert.ok(await action.isEnabled());
    await action.click();
    await state('calls');
    assert.match(await desk.innerText(), /J\.R\./);
    await click(/Start again/);
    await state('opening');
    console.log(width + 'px · refusal, acceptance, missing reply, verification, callback and reset pass.');
    await done();
  }
} finally {
  await browser.close();
}

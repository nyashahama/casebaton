import assert from 'node:assert/strict';
import { launch, isolated, url, frames, engine } from './preview.mjs';
const browser = await launch();
const widths = process.argv.length > 2 ? process.argv.slice(2).map(Number) : [1440, 820, 390, 320];
try {
  for (const width of widths) {
    const { page, done } = await isolated(browser, {
      viewport: { width, height: width >= 900 ? 850 : 780 },
      reducedMotion: 'reduce',
    });
    await page.goto(url);
    await page.evaluate(() => document.fonts.ready);
    const ink = page.getByRole('group', { name: 'Two dates for N.D.' });
    const desk = page.locator('[data-theatre]').first();
    const press = (name) => desk.getByRole('button', { name }).first().click();
    const day = (start) => ink.getByRole('button', { name: new RegExp(start) });
    const owner = page.locator('.staff-btn');
    assert.equal(await ink.getByRole('button').count(), 2, 'Both ends of the handoff must be inspectable');
    const check = async (wed, mon, person) => {
      await frames(page);
      const plate = await ink.boundingBox();
      assert.ok(
        plate.width > Math.min(width * 0.32, 430) && plate.height >= 136,
        'illustration lost its usable width',
      );
      assert.match(await day('10:30').innerText(), wed);
      assert.match(await day('08:00').innerText(), mon);
      assert.match(await owner.getAttribute('aria-label'), person);
      for (const button of [day('10:30'), day('08:00')]) {
        const box = await button.boundingBox();
        assert.ok(box.width >= 44 && box.height >= 44);
        assert.ok(box.x >= 0 && box.x + box.width <= width + 0.5, 'date reaches edge at ' + width);
      }
    };
    const inspect = async (trigger, content) => {
      await trigger.scrollIntoViewIfNeeded();
      await trigger.focus();
      await trigger.press('Enter');
      const pop = page.locator('.popover');
      await pop.waitFor();
      // The positioning callback and the focus frame are separate in WebKit.
      // Read the rendered task only when keyboard focus is in the dialogue.
      await page.waitForFunction(() => document.activeElement?.matches('.popover .tool'));
      await frames(page);
      assert.match(await pop.innerText(), content);
      const hit = await pop
        .locator('.tool')
        .first()
        .evaluate((n) => {
          const box = n.getBoundingClientRect();
          return n.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
        });
      assert.ok(hit, 'popover is not covered');
      await page.keyboard.press('Escape');
      await pop.waitFor({ state: 'hidden' });
      assert.ok(await trigger.evaluate((n) => n === document.activeElement));
    };
    await check(/Booked/, /Open slot/, /Thandi/);
    await inspect(day('10:30'), /keeps the Wednesday/);
    await inspect(day('08:00'), /J.R. asked/);
    await press(/CB-035/);
    await check(/Booked/, /Open slot/, /Anele/);
    await press(/Back to list/);
    await press(/Review offer/);
    await press(/Continue to offer/);
    await press(/Declines/);
    await check(/Booked/, /Open slot/, /Thandi/);
    await press(/Try another/);
    await press(/Accepts/);
    await check(/On hold/, /On hold/, /Sipho/);
    await inspect(owner, /Sipho K\.[\s\S]*check both dates/i);
    await press(/No hospital reply/);
    await inspect(day('10:30'), /Neither place/);
    await check(/On hold/, /On hold/, /Sipho/);
    await press(/Check again/);
    for (const name of ['Monday booked', 'Wednesday released', 'Same booking change']) {
      await desk.getByRole('checkbox', { name: new RegExp(name) }).check();
      await check(/On hold/, /On hold/, /Sipho/);
    }
    await press(/Show callbacks/);
    await check(/Released/, /Confirmed/, /Thandi/);
    await inspect(day('08:00'), /booker verified/);
    await inspect(day('10:30'), /released Wednesday/);
    await inspect(owner, /Anele D\.[\s\S]*12:00/);
    await press(/Start again/);
    await check(/Booked/, /Open slot/, /Thandi/);
    console.log(engine, width, 'both dates, context, refusal, holds, owner, callback and reset passed');
    await done();
  }
} finally {
  await browser.close();
}

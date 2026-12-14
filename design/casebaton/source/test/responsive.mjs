import { launch, isolated, url, frames, engine } from './preview.mjs';
import assert from 'node:assert/strict';
const b = await launch();
try {
  const { page: p, done } = await isolated(b, {
    viewport: { width: 768, height: 1024 },
    reducedMotion: 'reduce',
    hasTouch: true,
  });
  const size = async (width, height = 940) => {
    await p.setViewportSize({ width, height });
    await frames(p);
    await frames(p);
    assert.equal(await p.evaluate(() => document.documentElement.scrollWidth), width);
  };
  const click = (sel) => p.locator(sel).first().tap();
  await p.goto(url);
  await p.locator('.phone-days').waitFor({ timeout: 2700 });
  for (const width of [700, 768, 820, 899]) {
    await size(width);
    const calendar = p.locator('.calendar-wrap'),
      jobs = p.locator('.side-wrap');
    const [left, right] = await Promise.all([calendar.boundingBox(), jobs.boundingBox()]);
    assert.ok(right.x >= left.x + left.width - 1 && Math.abs(left.y - right.y) < 2);
    for (const [idx, ref] of ['opening', 'CB-027', 'CB-029'].entries()) {
      await p.locator('.phone-days .switcher button').nth(idx).tap();
      await p.locator('[data-ref="' + ref + '"]').waitFor();
      assert.equal(await p.locator('.phone-days .appointment').count(), 4);
      await p.locator('[data-view=opening] .choice').first().waitFor();
    }
    await click('[aria-label="Reset example"]');
    await p.locator('[data-ref=opening]').waitFor();
    console.log(width, engine, 'tablet mornings, fixed reserve list and reset');
  }
  await p.locator('.choice').nth(2).tap();
  await p.locator('.phone-days [data-ref="CB-029"].selected').waitFor();
  await click('[aria-label="Back to list"],.side .go');
  await click('.main-action');
  await click('.side .pair-btn .primary');
  await click('.side .pair-btn .primary');
  await p.locator('[data-view=hospital]').waitFor();
  await click('.proof input');
  await p.locator('.proof .verified').waitFor();
  for (const width of [900, 1120, 1000, 768, 699, 390, 375, 320, 1440]) {
    await size(width, width > 600 ? 925 : 740);
    const sel =
      width >= 900
        ? '.week .appointment.held'
        : width >= 700
          ? '.phone-days .appointment.held'
          : '.linked-days .held';
    await p.locator(sel).first().waitFor();
    assert.equal(await p.locator('.proof input:checked').count(), 1);
    assert.ok(await p.locator('.proof~button.go').isDisabled());
    const img = p.locator('.overview-band img');
    await img.evaluate((el) => el.decode());
    assert.equal(await img.evaluate((el) => el.naturalWidth), width <= 600 ? 390 : 1440);
    const cta = await p
      .locator('.intro .cta-pair > *')
      .evaluateAll((ns) => ns.map((n) => n.getBoundingClientRect().top));
    assert.ok(Math.abs(cta[0] - cta[1]) < 2, width + ' primary actions fit');
    if (width === 320 || width === 768 || width === 1440) {
      await click('.workspace-preview');
      await p.locator('dialog .shot-viewport').waitFor();
      assert.equal(
        await p.locator('.shot-viewport img').evaluate((el) => el.naturalWidth),
        width === 320 ? 390 : 1440,
      );
      await click('.gallery .dialog-top button');
    }
  }
  await done();
  console.log(
    'Checkboxes, both holds, primary actions, screenshot source and width changes passed with touch.',
  );
} finally {
  await b.close();
}

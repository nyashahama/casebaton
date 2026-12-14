import { root, launch, isolated, url, engine, frames } from './preview.mjs';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const browser = await launch();
try {
  const actual = readFileSync(root + '/Before-the-list.pdf');
  assert.equal(actual.subarray(0, 5).toString(), '%PDF-');
  for (const width of [1440, 801, 800, 390, 320]) {
    const { page: p, done } = await isolated(browser, {
      viewport: { width, height: 860 },
      reducedMotion: 'reduce',
    });
    await p.goto(url + '#/contact/?topic=pilot');
    const guide = p.getByRole('link', { name: 'Download the handout', exact: true });
    await p.locator('[data-plan=pilot]').waitFor();
    assert.equal(await guide.count(), 1, 'Walkthrough includes a single separate four-page handout');
    await p.evaluate(() => document.fonts.ready);
    await guide.focus();
    await frames(p);
    const sample = p.locator('.paper-session img');
    await sample.evaluate((n) => n.decode());
    assert.ok((await sample.boundingBox()).width >= 270);
    assert.ok(await guide.evaluate((n) => n.getBoundingClientRect().bottom < innerHeight + 1));
    assert.equal(await p.evaluate(() => document.documentElement.scrollWidth), width);
    assert.equal((await guide.getAttribute('href')).split(',')[1], actual.toString('base64'));
    if ([390, 1440].includes(width)) {
      const [down] = await Promise.all([p.waitForEvent('download'), guide.press('Enter')]);
      assert.equal(down.suggestedFilename(), 'CaseBaton-Before-the-list.pdf');
      assert.ok(readFileSync(await down.path()).equals(actual));
    }
    await p.locator('.plan-pick button').last().click();
    await p.locator('[data-plan=security]').waitFor();
    assert.equal(await guide.count(), 1);
    assert.ok(p.url().endsWith('#/contact/?topic=security'));
    await done();
    console.log(engine, width, 'offline four-page handout, section fit and topic independence passed.');
  }
} finally {
  await browser.close();
}

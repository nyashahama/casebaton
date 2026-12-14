import { launch, isolated, engine, url } from './preview.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const timing = JSON.parse(readFileSync('movie/timing.json', 'utf8'));
const browser = await launch();
try {
  for (const w of [1366, 390]) {
    const { page: p, done } = await isolated(browser, {
      viewport: { width: w, height: w > 600 ? 820 : 844 },
    });
    await p.goto(url);
    await p.getByRole('button', { name: 'Watch the tour' }).first().click();
    const v = p.locator('dialog video');
    await v.waitFor();
    await p.waitForFunction(() => {
      const v = document.querySelector('video');
      return v?.currentTime > 0.05 || v?.error;
    });
    const info = await v.evaluate((v) => [v.videoWidth, v.videoHeight, v.duration, v.error?.message]);
    console.log('media', engine, w, JSON.stringify(info));
    assert.equal(info[0], 1920);
    assert.equal(info[1], 1080);
    assert.ok(Math.abs(info[2] - timing.seconds) < 0.12);
    await p.waitForFunction(() => {
      const v = document.querySelector('video');
      return (
        v.textTracks.length === 1 && v.textTracks[0].mode === 'showing' && v.textTracks[0].cues?.length === 15
      );
    });
    const topics = p.locator('.movie-chapters button');
    assert.equal(await topics.count(), timing.scenes.length);
    await topics.nth(5).click();
    await p.waitForFunction(() => {
      const v = document.querySelector('video');
      return v.currentTime >= 27.4 && v.currentTime < 33 && v.readyState >= 2;
    });
    await p.getByRole('button', { name: 'Read transcript' }).click();
    await p.getByText('The hospital bookings team checks', { exact: false }).first().waitFor();
    assert.ok(await v.evaluate((v) => v.paused));
    assert.ok(await p.locator('dialog').evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
    await p.keyboard.press('Escape');
    await p.locator('dialog[open]').waitFor({ state: 'detached' });
    assert.equal(await v.count(), 0);
    await done();
  }
} finally {
  await browser.close();
}

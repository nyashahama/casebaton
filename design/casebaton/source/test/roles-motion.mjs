import { launch, isolated, url, frames, engine } from './preview.mjs';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
const b = await launch();
const shots = process.env.ROLE_SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
const rows = [
  ['clerk', 0, 'Booking changed', 'Both dates verified', 'Confirm Monday'],
  ['booker', 0, 'Patient accepted', 'Check booking', 'New slot booked'],
  ['manager', 0, 'Slot reported', 'Room checked', 'Awaiting approval'],
  ['practice', 0, 'Slot released', 'Call attempted', 'Agree a new date'],
  ['surgeon', 1, 'CB-026', 'Left eye', 'Still needed'],
  ['anaesthetist', 1, 'CB-019', '25 March', 'Recheck 16 March'],
  ['pharmacy', 1, 'CB-027', 'Toric IOL', 'Tue 07:00'],
  ['finance', 2, 'Match episode', 'Check payment', 'Reconciled'],
  ['admin', 2, 'Booking changed', 'Both dates verified', 'Read only'],
];
try {
  for (const width of process.argv.length > 2 ? process.argv.slice(2).map(Number) : [1440, 390]) {
    const { page: p, done } = await isolated(b, {
      viewport: { width, height: width > 800 ? 920 : 844 },
      reducedMotion: 'no-preference',
    });
    await p.goto(url + '#/teams/clerk/');
    await p.evaluate(() => document.fonts.ready);
    const active = p.locator('.team-slide:not([aria-hidden=true])');
    const now = (step) => active.locator('[data-beat="' + step + '"]');
    const control = active.locator('.reel-control');
    await control.waitFor({ timeout: 3200 });
    for (const [role, group, ...expected] of rows) {
      await p.locator('[data-team="' + group + '"]').click();
      await p.locator('[data-role="' + role + '"]').click();
      await p.locator('[data-scene="' + role + '"]:not([aria-hidden=true]) .visual').waitFor();
      await active.locator('.visual').scrollIntoViewIfNeeded();
      if (await now(2).count()) await control.click();
      for (let j = 0; j < 3; j++) {
        await now(j).waitFor({ timeout: 5700 });
        if (role === 'clerk' && j === 0) {
          await control.click();
          await active.locator('.reel-control[aria-label^="Resume"]').waitFor();
          const time = await active.locator('.reel-clock').getAttribute('stroke-dashoffset');
          await p.waitForFunction(
            () =>
              new Promise((r) =>
                requestAnimationFrame(() =>
                  requestAnimationFrame(() => requestAnimationFrame(() => r(true))),
                ),
              ),
          );
          assert.equal(await active.locator('.reel-clock').getAttribute('stroke-dashoffset'), time);
          await control.click();
        }
        await frames(p);
        const view = active.locator('.visual');
        assert.ok((await view.innerText()).includes(expected[j]), role + ' frame ' + j);
        const overlap = await active.evaluate((slide) => {
          const button = slide.querySelector('.reel-control').getBoundingClientRect();
          const elements = [...slide.querySelectorAll('.visual .sheet')];
          const visible = (el) => el.offsetWidth && getComputedStyle(el).visibility !== 'hidden';
          return elements
            .filter(visible)
            .filter((el) => {
              const r = el.getBoundingClientRect();
              return (
                r.right > button.left + 4 &&
                r.bottom > button.top + 4 &&
                r.left < button.right - 4 &&
                r.top < button.bottom - 4
              );
            })
            .map((el) => el.className);
        });
        assert.deepEqual(
          overlap,
          [],
          role + ' control covers a card at ' + width + ' on frame ' + j + ': ' + overlap,
        );
        if (shots) {
          await p.waitForTimeout(380);
          await active
            .locator('.reel')
            .screenshot({ path: shots + '/' + width + '-' + role + '-' + j + '.png' });
        }
      }
      await active.locator('.reel-control[aria-label^="Replay"]').waitFor();
      console.log(engine, width, role, 'three states, end and replay visible');
    }
    await control.click();
    await now(0).waitFor();
    await p.emulateMedia({ reducedMotion: 'reduce' });
    await now(2).waitFor();
    await p.locator('[data-team="0"]').click();
    await p.locator('[data-scene="clerk"]:not([aria-hidden=true]) [data-beat="2"]').waitFor();
    const rectangle = await active.locator('.visual').boundingBox();
    const { x, y, width: w, height: h } = rectangle;
    await p.mouse.move(x + w * 0.78, y + h * 0.45);
    await p.mouse.down();
    await p.mouse.move(x + w * 0.13, y + h * 0.45, { steps: 15 });
    await p.mouse.up();
    await p.locator('[data-role="manager"][aria-pressed=true]').waitFor();
    await done();
  }
} finally {
  await b.close();
}

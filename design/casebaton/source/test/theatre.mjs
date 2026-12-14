import { launch, isolated, url, frames, engine } from './preview.mjs';
import assert from 'node:assert/strict';
import sample from '../app/example.mjs';
const b = await launch(),
  problems = [];
try {
  for (const width of [1440, 900, 390, 320]) {
    const mobile = width < 900,
      { page: p, done } = await isolated(b, {
        viewport: { width, height: width === 320 ? 596 : width === 900 ? 720 : 844 },
        reducedMotion: 'reduce',
      });
    const fail = (m) => problems.push(width + ' ' + m);
    const check = (cond, m) => {
      if (!cond) fail(m);
    };
    const el = (s) => p.locator(s).first(),
      click = (s) => el(s).click();
    const side = (s) => el('[data-view="' + s + '"]').waitFor();
    const button = (label) => p.locator('.desk').getByRole('button', { name: label, exact: true }).first();
    const peek = async (loc, content, how = 'click') => {
      await loc.scrollIntoViewIfNeeded();
      await loc.focus();
      if (how === 'keyboard') await loc.press('Enter');
      else await loc.click();
      const bubble = el('.popover');
      await bubble.waitFor();
      await frames(p);
      const info = await bubble.evaluate((el) => {
        const { x, y, right, bottom } = el.getBoundingClientRect();
        const close = el.querySelector('.tool'),
          r = close.getBoundingClientRect();
        return [
          x >= 0 && y >= 0 && right <= innerWidth + 1 && bottom <= innerHeight + 1,
          close.contains(document.elementFromPoint(r.x + 6, r.y + 7)),
          document.activeElement === close,
          el.innerText.slice(0, 128),
        ];
      });
      check(
        info[0] && info[1] && info[2],
        'detail outside viewport, hidden or missing focus ' + JSON.stringify(info).slice(0, 154),
      );
      check((await bubble.innerText()).includes(content), 'wrong detail ' + content);
      if (content === 'CB-031') {
        check((await bubble.innerText()).includes('Anele D.'), 'case owner missing');
        check((await bubble.innerText()).includes('Fri 13 Mar · 14:30'), 'due time missing');
      }
      if (how === 'keyboard') await p.keyboard.press('Escape');
      else await bubble.locator('button').click();
      await bubble.waitFor({ state: 'detached' });
      check(await loc.evaluate((node) => document.activeElement === node), 'focus lost from ' + content);
    };
    try {
      await p.goto(url);
      await side('opening');
      await p.evaluate(() => document.fonts.ready);
      await peek(el('.staff-btn'), 'Sipho K.', 'keyboard');
      if (mobile) await peek(el('.phone-slot'), 'J.R.');
      else {
        for (const [i, entry] of sample.week.flatMap((day) => day.events).entries()) {
          await peek(
            el('[data-ref="' + entry.id + '"]'),
            entry.id === 'opening' ? 'J.R.' : entry.id,
            i % 2 === 0 ? 'keyboard' : 'click',
          );
        }
      }
      for (const [i, candidate] of sample.people.entries()) {
        if (!i) continue;
        await p.locator('.choice').nth(i).click();
        await side('unavailable');
        check(
          (await el('.side').innerText()).includes(candidate.reason),
          'missing eligibility reason ' + candidate.id,
        );
        check(
          await p.locator('.stages button').last().isDisabled(),
          'callback accessible with ineligible ' + candidate.id,
        );
        await button('Back to list').click();
        await side('opening');
      }
      await click('.main-action');
      await side('readiness');
      for (const [i, record] of sample.checks.entries())
        await peek(p.locator('.read-check').nth(i), record.source, i % 2 === 0 ? 'keyboard' : 'click');
      await button('Expand example').click();
      await p.locator('dialog[open] .desk').waitFor();
      if (mobile) {
        for (const [i, d] of sample.week.entries()) {
          await p.locator('.phone-days .switcher button').nth(i).click();
          await p.locator('.phone-days [data-ref="' + d.events[0].id + '"]').waitFor();
          check((await p.locator('.phone-days .appointment').count()) === d.events.length, 'wrong day');
        }
      }
      await peek(el('[data-ref="CB-024"]'), 'Wednesday', 'keyboard');
      await p.locator('dialog[open]').waitFor();
      await p.keyboard.press('Escape');
      await p.locator('dialog').waitFor({ state: 'detached' });
      await frames(p);
      check(
        await button('Expand example').evaluate((el) => document.activeElement === el),
        'focus not restored after expansion',
      );
      await side('readiness');
      await button('Continue to offer').click();
      await side('answer');
      await button('Declines').click();
      await side('declined');
      check(await p.locator('.stages button').last().isDisabled(), 'callback shortcut from declined offer');
      await button('Try another answer').click();
      await button('Accepts').click();
      await side('hospital');
      if (!mobile) check((await p.locator('.appointment.held').count()) === 2, 'missing held dates');
      check(await p.locator('.stages button').last().isDisabled(), 'callback shortcut before proof');
      await click('.no-reply');
      await side('missing');
      check(await p.locator('.stages button').last().isDisabled(), 'callback shortcut with no reply');
      await button('Check again').click();
      await side('hospital');
      for (const check of await p.locator('.proof input').all()) await check.check();
      await button('Show callbacks').click();
      await side('calls');
      if (!mobile) {
        await peek(el('[data-ref="opening"][data-state="booked"]'), 'verified Monday');
        await peek(el('[data-ref="CB-024"][data-state="released"]'), 'released Wednesday');
      }
      await button('Start again').click();
      await side('opening');
      await done();
    } catch (e) {
      fail(e.message.slice(0, 200));
      await p.close();
    }
    console.log(engine, width, 'checked', problems.filter((v) => v.startsWith(width + ' ')).length, 'issues');
  }
} finally {
  await b.close();
}
for (const issue of problems) console.log(issue.replaceAll('\n', ' ').slice(0, 204));
assert.equal(problems.length, 0);

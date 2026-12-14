import { launch, isolated, frames, url, engine } from './preview.mjs';
import assert from 'node:assert/strict';
const b = await launch();
const sizes = process.argv.slice(2).map(Number);
try {
  for (const width of sizes.length ? sizes : [1440, 900, 768, 390, 320]) {
    const { page: p, done } = await isolated(b, {
      viewport: { width, height: width < 500 ? 800 : 932 },
      reducedMotion: width === 1440 ? 'no-preference' : 'reduce',
    });
    await p.goto(url + '#/product/?view=booking');
    const panel = p.getByRole('region', { name: /When can the clerk/ });
    await panel.waitFor({ timeout: 2800 });
    // The hash router restores focus after the first render. Wait for the route to settle.
    await p.waitForFunction(() => document.activeElement.id === 'main');
    await p.evaluate(() => document.fonts.ready);
    const steps = panel.getByRole('group', { name: 'Booking history' }).getByRole('button');
    const choice = panel.getByRole('group', { name: 'Compare bookings' }).getByRole('button');
    assert.equal(await steps.count(), 3);
    const proof = panel.locator('.transfer-record');
    const job = panel.locator('.transfer-task');
    const link = panel.getByRole('link');
    const focus = async (control) =>
      assert.ok(
        await control.evaluate((n) => document.activeElement === n),
        await p.evaluate(() => document.activeElement.tagName + ' ' + document.activeElement.className),
      );
    for (const [who, id, ref, initial, original, earlier, stamps] of [
      [0, 'CB-016', 'HB-55120', 'Thandi M.', '09:45', '12:30', ['Thu 11:12', 'Fri 12:06', 'Fri 12:22']],
      [1, 'CB-021', 'HB-55131', 'Nomsa Z.', '10:00', '12:00', ['Fri 10:51', 'Fri 13:27', 'Fri 13:58']],
    ]) {
      await choice.nth(who).focus();
      await p.keyboard.press('Space');
      await frames(p);
      await focus(choice.nth(who));
      assert.equal(await choice.nth(who).getAttribute('aria-pressed'), 'true');
      assert.equal(await steps.nth(2).getAttribute('aria-pressed'), 'true');
      for (const beat of [0, 1, 2, 1, 2]) {
        const at = steps.nth(beat);
        await at.focus();
        await p.keyboard.press('Enter');
        await frames(p);
        await focus(at);
        assert.ok((await at.innerText()).includes(stamps[beat]));
        assert.equal(await at.getAttribute('aria-pressed'), 'true');
        const evidence = await proof.innerText(),
          next = await job.innerText();
        assert.ok(evidence.includes(id));
        assert.ok(evidence.includes(beat === 0 ? initial : 'Sipho K.'));
        assert.equal(evidence.includes(ref), beat > 0);
        for (const value of [original, earlier])
          assert.ok((await panel.locator('.transfer-dates').innerText()).includes(value));
        const open = who === 0 && beat === 2;
        assert.equal(await proof.locator('[data-checked="true"]').count(), beat < 2 ? 0 : open ? 3 : 1);
        assert.equal(next.includes('14:30'), open);
        assert.equal(next.includes('15:00'), who === 1 && beat === 2);
        assert.ok(next.includes(open ? 'Confirm Monday' : 'Contact on hold'));
        assert.equal(
          await link.getAttribute('href'),
          'https://demo.casebaton.com/' + (open ? 'clerk' : 'booker'),
        );
        const cut = await panel.evaluate((el) =>
          [...el.querySelectorAll('*')]
            .filter(
              (n) =>
                n instanceof HTMLElement &&
                n.clientWidth &&
                n.scrollWidth - n.clientWidth > 2 &&
                !n.classList.contains('sr-only'),
            )
            .map((n) => [n.tagName, n.className, n.scrollWidth - n.clientWidth]),
        );
        assert.deepEqual(cut, [], width + ': ' + JSON.stringify(cut));
        assert.equal(await p.evaluate(() => document.documentElement.scrollWidth), width);
      }
    }
    await steps.first().click();
    await choice.first().click();
    await frames(p);
    assert.ok((await job.innerText()).includes('14:30'));
    assert.ok((await p.url()).endsWith('#/product/?view=booking'));
    if (width !== 1440)
      assert.equal(await panel.evaluate((el) => el.getAnimations({ subtree: true }).length), 0);
    await done();
    console.log(
      width,
      engine,
      'two histories, three timestamps, callback rules, actor, links, keyboard, reversal and layout passed.',
    );
  }
} finally {
  await b.close();
}

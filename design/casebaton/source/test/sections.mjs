import { launch, isolated, engine, frames, url } from './preview.mjs';
import assert from 'node:assert/strict';
const b = await launch();
try {
  for (const width of [1440, 390]) {
    const { page: p, done } = await isolated(b, {
      viewport: { width, height: width > 900 ? 925 : 778 },
      reducedMotion: 'reduce',
    });
    const target = async (id, tab) => {
      await p.waitForFunction((id) => document.activeElement.id === id, id, { timeout: 2400 });
      await frames(p);
      const y = await p.locator('#' + id).evaluate((el) => el.getBoundingClientRect().top);
      assert.ok(y >= 72 && y < 190, 'target visible below navigation: ' + y);
      assert.equal(await p.locator('.product-stage').getAttribute('data-current'), tab);
    };
    await p.goto(url + '#/notes/when-the-reply-never-comes-back/');
    const note = p.getByRole('link', { name: 'Inspect the booking hold' });
    await note.click();
    await note.waitFor({ state: 'detached' });
    await target('transfer-heading', 'booking');
    assert.match(await p.locator('.transfer-task').innerText(), /15:00/);
    await p.goBack();
    await note.waitFor();
    const fromFooter = (name) => p.locator('footer').getByRole('link', { name, exact: true }).click();
    await fromFooter('Booking changes');
    await target('transfer-heading', 'booking');
    assert.match(await p.locator('.transfer-task').innerText(), /14:30/);
    await fromFooter('Register and payments');
    await target('register-heading', 'finance');
    await fromFooter('Register and payments');
    await target('register-heading', 'finance');
    await p.goBack();
    await target('transfer-heading', 'booking');
    await done();
    console.log(
      engine,
      width,
      'field note to the matching case, booking and register sections, back and repeated links',
    );
  }
} finally {
  await b.close();
}

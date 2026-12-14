import assert from 'node:assert/strict';

// Calendar arrows move between bookings and days, Enter opens a record, Escape returns focus to
// where the person was, and search and the view menu work from the keyboard.
export async function checkKeys(desk) {
  const p = await desk.open('/clerk', { width: 1430, height: 900 });
  const key = (name) => p.keyboard.press(name);
  const focus = (selector) => p.locator(selector).first().focus();
  const active = (selector) => p.waitForFunction((s) => document.activeElement.matches(s), selector);
  await focus('.ball.opening');
  await key('ArrowRight');
  await active('.ball[data-time="6240"]');
  await key('ArrowDown');
  await active('.ball[data-time="6285"]');
  await key('ArrowUp');
  await active('.ball[data-time="6240"]');
  await key('ArrowLeft');
  await active('.ball.opening');
  await key('Enter');
  await active('.details');
  await key('Escape');
  await active('.ball.opening');
  await key('Control+k');
  await active('[role=combobox]');
  await p.locator('[role=combobox]').fill('zz999');
  await p.getByText('No matches', { exact: true }).waitFor();
  await p.locator('[role=combobox]').fill('');
  await key('ArrowDown');
  assert.equal(await p.locator('[role=combobox]').getAttribute('aria-activedescendant'), 'hit-1');
  await key('Escape');
  await active('.ball.opening');
  await focus('.priority button');
  await key('Enter');
  await active('.details');
  await key('Escape');
  await active('.priority button');
  await focus('.viewmenu button');
  await key('Enter');
  await p.locator('.viewopts').waitFor();
  await key('Escape');
  await active('.viewmenu button');
  await p.locator('.viewopts').waitFor({ state: 'detached' });
  await focus('.ball[data-time="7680"]');
  await key('ArrowRight');
  await active('.ball[data-time="9180"]');
  await key('ArrowRight');
  await active('.ball[data-time="10680"]');
  await key('Enter');
  await active('.details');
  await key('Escape');
  await active('.ball[data-time="10680"]');
  assert.deepEqual(p.faults, []);
  console.log('✓ Keyboard: adjacent and hidden days, time rows, selection, Escape, focus return, search, view menu');
  await p.close();
}

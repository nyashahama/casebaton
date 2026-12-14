// The examples use the working prototype. Capture each state independently and
// keep the heading, notebook ground and captions as editable Inkscape layers.
import { launch, isolated, url, frames } from '../test/preview.mjs';
import { language, add, layer, display, text, rect, ink, back, slate, img, tick, save } from './studies.mjs';
const browser = await launch();

async function sample(width, route) {
  const { page: p, done } = await isolated(browser, {
    viewport: { width, height: 1450 },
    deviceScaleFactor: width < 600 ? 2 : 1.25,
    reducedMotion: 'reduce',
  });
  await p.goto(url + '#' + route);
  await p.evaluate(() => document.fonts.ready);
  const press = async (name) =>
    p.locator('[data-theatre]').first().getByRole('button', { name }).first().click();
  const shot = async (selector) => {
    const target = p.locator(selector).first();
    await target.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
    await frames(p);
    const { width: w, height: h } = await target.boundingBox();
    const frame = await target.screenshot({ animations: 'disabled' });
    return (x, y, width) => img(x, y, width, (width * h) / w, frame.toString('base64'), 'png');
  };
  return { p, done, press, shot };
}
const title = (name, sub, h = 1000) => language(name, sub, 1440, h);
const note = (x, y, head, detail) =>
  tick(x + 12, y - 7) +
  text(x + 40, y, head, 21, 600, ink, -0.6) +
  text(x + 40, y + 31, detail, 16, 460, slate);
const desktop = (frame, y, bg, h) => {
  add(layer('Backing', rect(96, y, 1248, h, bg, 24)));
  add(layer('Application study', frame(144, y + 36, 1152)));
};
const trio = (items, y, w = 345) => {
  for (const [i, [frame, role, copy]] of items.entries()) {
    const x = (1440 - 808 - w) / 2 + i * 404;
    add(layer(role, frame(x, y, w) + note(x, 888, role, copy)));
  }
};
try {
  const morning = await sample(1440, '/');
  await morning.p.locator('.week .appointment').first().waitFor();
  title('Theatre 2', 'Desktop · Fictional example', 1098);
  add(
    layer(
      'Heading',
      display(94, 218, 'Who can take Monday?', 68) +
        text(1344, 209, '16 to 18 March 2026', 17, 510, slate, -0.4, 'end'),
    ),
  );
  desktop(await morning.shot('.desk'), 276, back, 656);
  add(
    layer(
      'Notes',
      note(98, 1001, 'The opening', 'J.R. still needs a new date.') +
        note(501, 1001, 'The reserve list', 'Each hold has a reason.') +
        note(922, 1001, 'The next task', 'Thandi reviews one offer.'),
    ),
  );
  save('15-Calendar', 1440, 1098);
  await morning.done();
  const mobile = await sample(390, '/');
  await mobile.p.locator('.phone-slot').first().waitFor();
  title('One slot at a time', 'Phone · Fictional example');
  const opening = await mobile.shot('.desk');
  await mobile.press(/Review offer/);
  const readiness = await mobile.shot('.desk');
  await mobile.press(/Continue to offer/);
  await mobile.press(/Accepts/);
  const verification = await mobile.shot('.desk');
  add(layer('Backdrop', rect(96, 149, 1248, 666, back, 18)));
  trio(
    [
      [opening, 'The opening', 'Five people on the reserve list.'],
      [readiness, 'Ready to offer', 'N.D. meets four checks.'],
      [verification, 'On hold', 'Sipho verifies both dates.'],
    ],
    172,
  );
  save('16-Phone', 1440, 1000);
  await mobile.done();

  const web = await sample(1440, '/product/?view=hold');
  await web.p.locator('[data-transfer=hold]').waitFor();
  title('The hospital check', 'Desktop · Fictional example', 872);
  add(
    layer(
      'Heading',
      display(94, 217, 'Can the clerk make the call?', 66) +
        text(1344, 209, 'W.S.  /  CB-021', 17, 510, slate, -0.4, 'end'),
    ),
  );
  add(layer('Hospital record', (await web.shot('.transfer-live'))(96, 277, 1248)));
  add(
    layer(
      'Notes',
      note(96, 764, 'Two dates', 'Hold both places for now.') +
        note(501, 764, 'Two checks pending', 'Check the release and the case link.') +
        note(918, 764, 'Contact on hold', 'Wait for the hospital reply.'),
    ),
  );
  save('17-Handoff', 1440, 872);
  await web.done();
  const phone = await sample(390, '/product/?view=hold');
  await phone.p.locator('[data-transfer=hold]').waitFor();
  const waiting = await phone.shot('.transfer-live');
  await phone.p.locator('.transfer .switcher button').first().click();
  await phone.p.locator('[data-transfer=ready]').waitFor();
  const done = await phone.shot('.transfer-live');
  await phone.p.locator('.transfer-history button').nth(0).click();
  const first = await phone.shot('.transfer-live');
  title('Who has the next task?', 'Phone · Fictional examples');
  add(layer('Backdrop', rect(96, 149, 1248, 666, back, 18)));
  trio(
    [
      [first, 'K.M. accepts', 'Acceptance starts the check.'],
      [done, 'K.M. confirmed', 'Thandi can make the call.'],
      [waiting, 'W.S. still waiting', 'Sipho checks the hospital list.'],
    ],
    220,
    327,
  );
  save('18-Handoff-phone', 1440, 1000);
  await phone.done();
} finally {
  await browser.close();
}

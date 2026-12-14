import assert from 'node:assert/strict';
import { groups, navItems, roles } from '../../src/desk/structure.js';

// Every page of every workspace, and one record on each, at five display sizes: nothing overflows,
// nothing is empty, and finance, stock and administration never show patient details.
export async function checkCoverage(desk) {
  const problems = [];
  let screens = 0, sheets = 0;
  const audit = async (p, where) => {
    const bad = await p.evaluate(() => {
      const found = [];
      if (document.documentElement.scrollWidth > innerWidth + 1) found.push('horizontal scroll ' + document.documentElement.scrollWidth);
      const selector = 'button,input,select,textarea,.tag,.slot-line,.cell,.slot-meta,.ticket,.panel-body,.table-row,.modal-in,h1,h2,h3,.entry-title,.greeting,.list-tools,.dayhead,.dates,.who,.role-list,.move-card';
      for (const e of document.querySelectorAll(selector)) {
        if (!e.clientWidth || e.scrollWidth <= e.clientWidth + 2 || e.tagName === 'INPUT' || e.matches('.team,.pile,.av')) continue;
        found.push(`${e.className} (${e.scrollWidth} / ${e.clientWidth}) ${e.innerText.slice(0, 22)}`);
      }
      return found;
    });
    if (bad.length) problems.push([where, bad.slice(0, 4)]);
  };
  for (const [width, height] of [[1440, 920], [1024, 768], [820, 1024], [390, 844], [320, 710]]) {
    const p = await desk.open('/clerk', { width, height });
    for (const { role } of roles) {
      await p.start('/' + role);
      for (const k of groups[role].flat()) {
        const where = `${width}/${role}/${k}`;
        if (width <= 1019) await p.locator('.top').getByRole('button', { name: 'Menu' }).click();
        await p.locator('nav').getByRole('button', { name: navItems[k][0], exact: true }).click();
        await p.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
        screens += 1;
        const body = await p.locator('main').innerText();
        if (body.trim().length < 40) problems.push([where, 'missing ' + body.trim()]);
        await audit(p, where);
        if (width === 1440 && ['finance', 'pharmacy', 'admin'].includes(role) && /N\.D\.|K\.M\.|Monofocal acrylic IOL.*CB-024|082 •••/.test(body)) {
          problems.push([where, 'unexpected case data']);
        }
        const sample = p.locator('main .table-row, main .move-card, main .opening-card, main .decision-link, main .ball, main .offer-choice, main .audit-entry').first();
        if (await sample.count()) {
          await sample.click();
          const panel = p.locator('.panel-body').first();
          await panel.waitFor();
          sheets += 1;
          const text = await panel.innerText();
          if (text.length < 25) problems.push([where, 'empty details ' + text]);
          await audit(p, where + ' details');
          await panel.getByRole('button', { name: 'Close details', exact: true }).click();
        }
      }
    }
    for (const role of ['clerk', 'manager', 'finance', 'pharmacy', 'admin']) {
      await p.start('/' + role);
      for (const name of ['Notifications', 'Search', 'Switch workspace']) {
        await p.getByRole('button', { name, exact: true }).first().click();
        await p.locator('dialog[open]').waitFor();
        await audit(p, `${width}/${role}/${name}`);
        await p.keyboard.press('Escape');
        await p.locator('dialog[open]').waitFor({ state: 'detached' });
        sheets += 1;
      }
    }
    problems.push(...p.faults.map((fault) => [`${width} script`, fault]));
    await p.close();
  }
  assert.deepEqual(problems, []);
  console.log(`✓ ${screens} screens and ${sheets} details or dialogs across nine roles at five sizes`);
}

import { pathToFileURL } from 'node:url';
import { launch, isolated, engine, frames, root } from './preview.mjs';
import assert from 'node:assert/strict';
const browser = await launch();
const start = pathToFileURL(root + '/Design.html').href;
try {
  for (const width of [1440, 820, 390, 320]) {
    const { page: p, done } = await isolated(browser, {
      viewport: { width, height: 900 },
      reducedMotion: 'reduce',
    });
    await p.goto(start + '#website/pilotplan');
    const frame = p.frameLocator('#live');
    const confirm = async (key, url, selector, version) => {
      await frame.locator(selector).first().waitFor({ timeout: 12000 });
      await frames(p);
      assert.equal(await p.locator('#sectionList').inputValue(), key);
      assert.equal(await p.locator('#full').getAttribute('href'), url);
      assert.equal(await p.locator('[data-edition=' + version + ']').getAttribute('aria-pressed'), 'true');
      assert.equal(await p.evaluate(() => document.documentElement.scrollWidth), width);
      assert.equal(await p.evaluate(() => document.querySelector('#live').scrollWidth <= innerWidth), true);
      const clipping = await p.evaluate(() => {
        const els = [...document.querySelectorAll('nav button, .tools button, #full, select')].filter(
          (el) => el.getBoundingClientRect().width,
        );
        return els
          .filter((e) => {
            const r = e.getBoundingClientRect();
            return (
              r.left < 0 ||
              r.right > innerWidth + 0.1 ||
              !e.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))
            );
          })
          .map((e) => e.outerHTML.slice(0, 110));
      });
      assert.deepEqual(clipping, []);
    };
    const choose = async (version) => {
      const control = p.locator('[data-edition=' + version + ']');
      await control.focus();
      await control.press('Enter');
      await p.waitForFunction(
        (v) =>
          document
            .querySelector('#live')
            ?.getAttribute('src')
            ?.startsWith(v === 'original' ? 'reference/' : 'CaseBaton.html'),
        version,
      );
    };
    await confirm('pilotplan', 'CaseBaton.html#/contact/?topic=pilot', '[data-plan="pilot"]', 'website');
    if (width > 900) await p.locator('[data-size="390"]').click();
    const size = await p.locator('#live').evaluate((n) => n.clientWidth);
    await choose('original');
    await confirm(
      'pilotplan',
      'reference/CaseBaton.html#/contact/?topic=pilot',
      '[data-plan="pilot"]',
      'original',
    );
    assert.equal(await p.locator('#live').evaluate((n) => n.clientWidth), size);
    await p.locator('#sectionList').selectOption('hold');
    await confirm('hold', 'reference/CaseBaton.html#/product/?view=hold', '[data-transfer=hold]', 'original');
    await frame.locator('.transfer .switcher button').first().click();
    await p.waitForFunction(() => document.querySelector('#sectionList').value === 'changes');
    await choose('website');
    await confirm('changes', 'CaseBaton.html#/product/?view=handoff', '[data-transfer=ready]', 'website');
    await p.locator('#sectionList').selectOption('list');
    await confirm('list', 'CaseBaton.html#/', '.handoff-print', 'website');
    await choose('original');
    await confirm('list', 'reference/CaseBaton.html#/', '[data-theatre]', 'original');
    assert.equal(await frame.locator('.handoff-print').count(), 0);
    await p.reload();
    await confirm('list', 'reference/CaseBaton.html#/', '[data-theatre]', 'original');
    await p.locator('[data-mode=identity]').click();
    await frame.locator('#exchange').waitFor();
    assert.equal(await p.locator('#full').getAttribute('href'), 'Identity.html');
    await p.locator('[data-mode=website]').click();
    await confirm('list', 'reference/CaseBaton.html#/', '[data-theatre]', 'original');
    await choose('website');
    await confirm('list', 'CaseBaton.html#/', '.handoff-print', 'website');
    console.log(
      engine,
      width,
      'original and Exchange share page, viewport, internal links and reload path. Guide and full-size links passed.',
    );
    await done();
  }
} finally {
  await browser.close();
}

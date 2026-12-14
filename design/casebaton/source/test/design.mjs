import { launch, isolated, engine, frames, root } from './preview.mjs';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const start = pathToFileURL(root + '/Design.html');
const b = await launch();
assert.ok(fs.existsSync(start), 'Design review opens from the exported folder');
try {
  for (const width of [1440, 390, 320]) {
    const { page: p, done } = await isolated(b, {
      viewport: { width, height: width > 800 ? 1000 : 819 },
      reducedMotion: 'reduce',
      deviceScaleFactor: width > 800 ? 0.75 : 1,
    });
    await p.goto(start.href + '#boards/17');
    const click = (s) => p.locator(s).first().click();
    const fit = async () => {
      await frames(p);
      const extent = await p.evaluate(() => [
        document.documentElement.scrollWidth,
        document.documentElement.scrollHeight,
        innerWidth,
        innerHeight,
      ]);
      assert.equal(extent[0], extent[2]);
      assert.ok(extent[1] <= extent[3] + 1);
    };
    const board = p.locator('#drawing');
    const checkBoard = async (id) => {
      await board.waitFor();
      await board.evaluate((n) => n.decode());
      assert.ok(
        (await board.getAttribute('src')).startsWith(
          'identity/drawings/' + String(id).padStart(2, '0') + '-',
        ),
      );
      assert.ok((await board.getAttribute('alt')).length > 10);
      assert.ok((await board.evaluate((n) => n.naturalWidth)) > 300);
      const dest = await p.locator('#full').getAttribute('href');
      assert.ok(fs.existsSync(new URL(dest, start)));
      await fit();
    };
    await checkBoard(17);
    if (width === 1440) {
      const list = fs
        .readdirSync(root + '/identity/drawings')
        .filter((f) => f.endsWith('.svg'))
        .sort();
      for (const [i, file] of list.entries()) {
        await p.locator('#boardList').selectOption(String(i + 1));
        await checkBoard(i + 1);
        assert.equal(await board.getAttribute('src'), 'identity/drawings/' + file);
      }
      await p.locator('#boardList').blur();
      await p.keyboard.press('ArrowLeft');
      await checkBoard(17);
    }
    if (width !== 320) await p.screenshot({ path: root + '/review/boards-' + width + '.png' });
    await click('#next');
    await checkBoard(18);
    await click('#zoom');
    assert.equal(await p.locator('#zoom').getAttribute('aria-pressed'), 'true');
    await click('#zoom');
    await click('#try');
    const frame = p.frameLocator('#live');
    await frame.locator('[data-transfer=hold]').waitFor({ timeout: 12300 });
    await fit();
    await frame.locator('.transfer .switcher button').first().click();
    await frame.locator('[data-transfer=ready]').waitFor();
    await frames(p);
    assert.equal(await p.locator('#sectionList').inputValue(), 'changes');
    await p.locator('#sectionList').selectOption('list');
    await frame.locator('.desk').first().waitFor();
    if (width === 1440) {
      await click('[data-size="390"]');
      await frame.locator('.phone-slot').waitFor();
      await fit();
      await frame.locator('.main-action').first().click();
      await frame.locator('.read-check').first().waitFor();
      await click('[data-size="820"]');
      await frame.locator('.phone-days').waitFor();
      assert.ok(await frame.locator('.read-check').first().isVisible());
      await click('[data-size="0"]');
      await frame.locator('.week .appointment').first().waitFor();
      assert.ok(await frame.locator('.read-check').first().isVisible());
    }
    // An internal navigation or tab switch must update the reviewer's full-size target.
    await frame.locator('footer a[href="#/product/"]').first().click();
    await frame.locator('.product-stage').waitFor();
    await p.waitForFunction(
      () => document.getElementById('full').getAttribute('href') === 'CaseBaton.html#/product/',
      null,
      { timeout: 2200 },
    );
    assert.equal(await p.locator('#sectionList').inputValue(), 'today');
    await frame.locator('[data-screen="report"]').click();
    await p.waitForFunction(
      () => document.getElementById('full').getAttribute('href') === 'CaseBaton.html#/product/?view=report',
      null,
      { timeout: 2200 },
    );
    assert.equal(await p.locator('#sectionList').inputValue(), 'reports');
    await click('[data-mode="github"]');
    await frame.locator('main article h1 img').waitFor({ timeout: 11800 });
    await fit();
    await click('[data-mode="boards"]');
    await checkBoard(18);
    await click('#prev');
    await checkBoard(17);
    await done();
    console.log(
      engine,
      width,
      'Design gallery, SVG zoom, responsive prototype, record link, README and offline controls passed.',
    );
  }
} finally {
  await b.close();
}

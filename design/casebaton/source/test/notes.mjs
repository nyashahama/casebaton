import { root, launch, isolated, engine } from './preview.mjs';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import fs from 'node:fs';
const views = ['Research.html', 'Verification.html'];
for (const name of views) assert.ok(fs.existsSync(root + '/' + name), name + ' is included');
const b = await launch();
try {
  for (const width of [320, 390, 820, 919, 920, 1440]) {
    const { page: p, done } = await isolated(b, {
      viewport: { width, height: 872 },
      reducedMotion: 'reduce',
    });
    for (const file of views) {
      await p.goto(pathToFileURL(root + '/' + file).href);
      await p.evaluate(() => document.fonts.ready);
      assert.equal(await p.locator('h1').count(), 1);
      assert.equal(await p.evaluate(() => document.documentElement.scrollWidth), width);
      const targets = await p.locator('a').evaluateAll((nodes) => nodes.map((n) => n.href));
      for (const target of targets) {
        const link = new URL(target);
        if (link.protocol === 'file:') assert.ok(fs.existsSync(link), link.pathname);
        else assert.equal(link.protocol, 'https:');
      }
      const summary = p.locator('nav summary');
      const entries = p.locator('nav a:visible');
      const small = width <= 919;
      assert.equal(await summary.isVisible(), small, file + ' mobile contents');
      if (small) {
        assert.equal(await entries.count(), 0);
        assert.ok((await p.locator('h1').boundingBox()).y < 220);
        await summary.focus();
        await p.keyboard.press('Enter');
      }
      assert.equal(await entries.count(), await p.locator('h2').count());
      assert.equal(await p.evaluate(() => document.documentElement.scrollWidth), width);
      await entries.last().click();
      await p.locator('h2:target').waitFor();
      if (width === 1440 && file === 'Research.html') await p.screenshot({ path: 'research-check.png' });
    }
    await done();
    console.log(
      engine,
      width,
      'research and verification pages, anchors, layout and local destinations passed',
    );
  }
} finally {
  await b.close();
}

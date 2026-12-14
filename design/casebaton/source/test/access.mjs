import { launch, isolated, frames, url } from './preview.mjs';
import { readFileSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const axe = readFileSync(process.env.AXE, 'utf8');
const browser = await launch();
const log = [];
const widths = process.argv.slice(2).map(Number);
try {
  for (const width of widths.length ? widths : [1440, 375]) {
    const { page: p, done } = await isolated(browser, {
      viewport: { width, height: width < 600 ? 790 : 960 },
      reducedMotion: 'reduce',
    });
    await p.goto(url + '#/');
    await p.addScriptTag({ content: axe });
    await p.evaluate(() => document.fonts.ready);
    const check = async (name) => {
      await frames(p);
      const result = await p.evaluate(async () => {
        const result = await axe.run(document, {
          runOnly: {
            type: 'tag',
            values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'],
          },
        });
        return result.violations.map((item) => ({
          id: item.id,
          impact: item.impact,
          nodes: item.nodes.map((n) => ({
            target: n.target.join(' '),
            summary: n.failureSummary.slice(0, 255),
          })),
        }));
      });
      console.log(width, name, result.map((i) => i.id + '=' + i.nodes.length).join(','));
      for (const v of result) log.push({ width, name, ...v });
    };
    const visit = async (path, ready) => {
      await p.evaluate((path) => {
        location.hash = path;
      }, path);
      await p.locator(ready).first().waitFor();
    };
    await check('home');
    const click = (selector) => p.locator(selector).first().click();
    await click('.main-action');
    await p.locator('.read-check').first().waitFor();
    await check('ready');
    await click('.read-check');
    await p.locator('.popover').waitFor();
    await check('popover');
    await p.keyboard.press('Escape');
    await click('.pair-btn .primary');
    await click('.pair-btn .primary');
    await p.locator('[data-view=hospital]').waitFor();
    await check('verification');
    await click('[aria-label="Expand example"]');
    await p.locator('dialog[open]').waitFor();
    await check('expand');
    await p.keyboard.press('Escape');
    await p.locator('dialog').waitFor({ state: 'detached' });
    if (width < 900) await click('nav [aria-label="Open menu"]');
    await p
      .getByRole('navigation', { name: 'Main navigation' })
      .getByRole('button', { name: 'Product' })
      .click();
    await p.locator('.nav-list').first().waitFor();
    await check('menu');
    await p.keyboard.press('Escape');
    await visit('/product/', '.product-stage');
    await check('screens');
    await click('.transfer .switcher button:last-child');
    await p.locator('[data-transfer=hold]').waitFor();
    await check('held booking');
    await click('.transfer-history button');
    await p.locator('[data-transfer=waiting]').waitFor();
    await check('accepted booking');
    await click('.open-shot');
    await p.locator('dialog[open] .capture').waitFor();
    await check('image');
    await p.keyboard.press('Escape');
    for (const [path, ready] of [
      ['/teams/pharmacy/', '.team-frame'],
      ['/pilot/', '.pilot-count'],
      ['/security/', '.access-card'],
      ['/contact/', '.agenda'],
      ['/notes/', '.note-list'],
      ['/notes/the-hospital-owns-the-booking/', 'article.note'],
      ['/legal/terms/', '.licences'],
    ]) {
      await visit(path, ready);
      await check(path);
    }
    await done();
  }
} finally {
  await browser.close();
  writeFileSync('access-check.json', JSON.stringify(log, null, 2));
}
assert.ok(!log.length, log.length + ' flagged combinations for review');

import { launch, isolated, engine, root, frames } from './preview.mjs';
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';

const file = pathToFileURL(root + '/Identity.html');
assert.ok(fs.existsSync(file), 'Open the self-contained brand guide');
const browser = await launch();
const sizes = process.argv.slice(2).map(Number);
try {
  for (const width of sizes.length ? sizes : [320, 390, 768, 1024, 1440]) {
    const motion = width === 1440;
    const { page: p, done } = await isolated(browser, {
      viewport: { width, height: width < 500 ? 810 : 940 },
      reducedMotion: motion ? 'no-preference' : 'reduce',
    });
    await p.goto(file.href);
    await p.evaluate(() => document.fonts.ready);
    const next = async (name, value) => {
      const btn = p.locator('[data-' + name + '="' + value + '"]');
      await btn.focus();
      await btn.press('Enter');
      await frames(p);
      assert.equal(await btn.getAttribute('aria-pressed'), 'true');
    };
    const fit = async () => {
      const issue = await p.evaluate(async () => {
        await Promise.all([...document.images].filter((i) => i.src).map((i) => i.decode()));
        return [
          document.documentElement.scrollWidth - innerWidth,
          ...[...document.querySelectorAll('button, p, h1, h2, h3, li, .spread, a, img')]
            .filter((el) => {
              const r = el.getBoundingClientRect();
              return (
                r.width &&
                ((el.nodeName === 'BUTTON' && el.scrollHeight > el.clientHeight + 2) ||
                  r.x < -1.5 ||
                  r.right > innerWidth + 1.5 ||
                  (el.tagName !== 'IMG' && el.scrollWidth > el.clientWidth + 2 && el.clientWidth > 0))
              );
            })
            .map((el) => [el.nodeName, el.textContent.substring(0, 40)]),
        ];
      });
      assert.deepEqual(issue, [0], width + 'px');
    };
    await fit();
    if (width <= 730) {
      const ratio = await p.locator('.task').evaluate((n) => n.firstElementChild.clientWidth / n.clientWidth);
      assert.ok(ratio >= 0.98, 'Stack both panels at full phone width');
    }
    const replay = p.locator('#replay');
    assert.equal(await replay.isVisible(), motion);
    if (motion) {
      await replay.click();
      await p.waitForFunction(() => document.querySelector('#exchange').dataset.phase === 'passing');
      await p.waitForFunction(() => document.querySelector('#exchange').dataset.phase === 'still');
    } else {
      assert.equal(await p.locator('#exchange').getAttribute('data-phase'), 'still');
    }
    assert.equal(await p.locator('h1').count(), 1);
    for (const tone of ['paper', 'black', 'white', 'ink']) {
      await next('tone', tone);
      for (const format of ['symbol', 'signature']) {
        await next('format', format);
        const id = format + '-' + tone;
        for (const ext of ['svg', 'png']) {
          const link = p.locator('#get-' + ext);
          const expected =
            root +
            '/identity/' +
            (ext === 'svg'
              ? 'logo/' + id + '.svg'
              : 'png/' + id + (format === 'symbol' ? '-512' : '-1600') + '.png');
          const bytes = fs.readFileSync(expected);
          const data = (await link.getAttribute('href')).split(',')[1];
          assert.deepEqual(Buffer.from(data, 'base64'), bytes);
          if (motion && engine === 'chromium' && tone === 'paper') {
            const [download] = await Promise.all([p.waitForEvent('download'), link.click()]);
            assert.ok(fs.readFileSync(await download.path()).equals(bytes));
            assert.equal(download.suggestedFilename(), 'CaseBaton-' + id + '.' + ext);
          }
        }
      }
    }
    for (const [name, hex] of Object.entries({
      baton: 'FF5B28',
      paper: 'FAF9F4',
      sage: 'E4EDE5',
      action: '0B5C4A',
      ink: '09362E',
    })) {
      await next('pigment', name);
      assert.match(await p.locator('#ink-spec').innerText(), new RegExp(hex));
    }
    for (const name of ['ledger', 'receiver', 'lens', 'theatre', 'pass']) {
      await next('plate', name);
      assert.equal(
        await p.locator('#print-download').getAttribute('download'),
        'CaseBaton-' + name + '.webp',
      );
      await fit();
    }
    for (const [step, owner, wed, mon] of [
      ['1', 'Sipho K.', 'On hold', 'On hold'],
      ['2', 'Thandi M.', 'Released', 'Confirmed'],
      ['0', 'Thandi M.', 'Booked', 'Open slot'],
    ]) {
      await next('moment', step);
      assert.match(await p.locator('#owner').innerText(), new RegExp(owner));
      assert.equal(await p.locator('#wed').textContent(), wed);
      assert.equal(await p.locator('#mon').textContent(), mon);
      await fit();
    }
    const missing = await p.evaluate(() =>
      [...document.links]
        .map((a) => a.getAttribute('href'))
        .filter((s) => s.startsWith('#') && !document.getElementById(s.slice(1))),
    );
    assert.deepEqual(missing, []);
    for (const relative of await p.evaluate(() =>
      [...document.links]
        .map((a) => a.getAttribute('href'))
        .filter((s) => s.includes('.html') && !s.startsWith('data:')),
    )) {
      assert.ok(fs.existsSync(new URL(relative, file)), relative);
    }
    if (process.env.AXE && engine === 'chromium' && [320, 1440].includes(width)) {
      await p.addScriptTag({ content: fs.readFileSync(process.env.AXE, 'utf8') });
      const issues = await p.evaluate(async () => {
        const result = await axe.run(document, {
          runOnly: {
            type: 'tag',
            values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'],
          },
        });
        return result.violations.map((v) => [
          v.id,
          v.nodes.slice(0, 3).map((n) => [n.target, n.failureSummary.slice(0, 140)]),
        ]);
      });
      assert.deepEqual(issues, []);
    }
    console.log(
      engine,
      width,
      'motion preference, eight marks, SVG and PNG sources, palette, five prints, three tasks and page fit passed.',
    );
    await done();
  }
} finally {
  await browser.close();
}

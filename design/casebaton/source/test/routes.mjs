import { readFileSync } from 'node:fs';
const shots = JSON.parse(readFileSync('screen/captures.json', 'utf8'));
import assert from 'node:assert/strict';
import { launch, isolated, engine, url } from './preview.mjs';
const b = await launch();
try {
  for (const [width, height] of [
    [1366, 840],
    [375, 782],
  ]) {
    const { page, done } = await isolated(b, { viewport: { width, height }, reducedMotion: 'reduce' });
    const find = (sel) => page.locator(sel).first(),
      click = (sel) => find(sel).click();
    const go = async (route, ready = 'h1') => {
      await page.goto(url + '#' + route);
      await page.waitForSelector(ready);
    };
    const widthOK = async () =>
      assert.equal(
        await page.evaluate(() => document.documentElement.scrollWidth),
        width,
        page.url().split('#')[1],
      );
    await go('/', '.team-frame');
    assert.equal(
      await find('.intro a').getAttribute('href'),
      'https://demo.casebaton.com/clerk/openings/O-1',
    );
    for (const [j, roles] of [
      ['0', ['clerk', 'manager', 'booker', 'practice']],
      ['1', ['surgeon', 'anaesthetist', 'pharmacy']],
      ['2', ['finance', 'admin']],
    ]) {
      await click('[data-team="' + j + '"]');
      for (const role of roles) {
        await click('[data-role="' + role + '"]');
        await page.waitForSelector('[data-scene="' + role + '"]:not([aria-hidden="true"])');
        assert.equal(
          await find('[data-scene="' + role + '"] a').getAttribute('href'),
          'https://demo.casebaton.com/' + role,
        );
        await widthOK();
      }
    }
    console.log(width, 'All nine staff examples and demo destinations passed.');
    if (process.env.JUST_ROLES) {
      await done();
      continue;
    }
    await go('/teams/booker/', '[data-scene="booker"]:not([aria-hidden="true"])');
    await go('/product/', '.product-stage');
    for (const key of ['booking', 'sessions', 'opening', 'finance', 'report', 'audit', 'today']) {
      await click('[data-screen="' + key + '"]');
      await page.waitForSelector('[data-current="' + key + '"]');
      const target = 'https://demo.casebaton.com' + shots.find((s) => s.file === key + '.png').path;
      assert.equal(await find('.product-stage a').getAttribute('href'), target);
      await click('.open-shot');
      await page.waitForSelector('dialog[open] .capture');
      assert.equal(await find('.shot-foot a').getAttribute('href'), target);
      await click('dialog .tool[aria-label="Close"]');
      await widthOK();
    }
    await click('[data-reg="CB-002"]');
    assert.match(await find('.receipt').innerText(), /pending/i);
    await click('[data-reg="CB-001"]');
    assert.match(await find('.receipt').innerText(), /18.450[,.]00/);
    await go('/pilot/', '.pilot-count');
    for (const [key, n] of [
      ['booked', 1],
      ['empty', 1],
      ['completed', 2],
    ]) {
      await click('[data-result="' + key + '"]');
      await page.waitForSelector('[data-total="' + n + '"]');
    }
    assert.match(await find('.capacity-result').innerText(), /72/);
    await find('input[name=weeks]').fill('54');
    await page.waitForSelector('[aria-invalid="true"]');
    await click('.reset-numbers');
    await page.locator('[aria-invalid=true]').waitFor({ state: 'detached' });
    await find('input[name=rate]').fill('1,25');
    await page.locator('.capacity-result').getByText(/5.400/).waitFor();
    await widthOK();
    await go('/security/', '.access-card');
    for (const role of [
      'finance',
      'clerk',
      'manager',
      'surgeon',
      'practice',
      'booker',
      'anaesthetist',
      'pharmacy',
      'admin',
    ]) {
      await find('.access-card select').selectOption(role);
      await page.waitForSelector('.access-card a[href$="/' + role + '"]');
      await widthOK();
    }
    await go('/notes/', '.note-list');
    const paths = await page
      .locator('.note-list a[href^="#/notes/"]')
      .evaluateAll((ns) => ns.map((n) => n.hash));
    assert.equal(new Set(paths).size, 3);
    for (const path of paths) {
      await go(path.slice(1), 'article.note');
      await widthOK();
    }
    for (const key of ['pilot', 'security', 'walkthrough']) {
      await go('/contact/?topic=' + key, '[data-plan="' + key + '"]');
      assert.equal(
        await find('.agenda a[href^="https://casebaton.com/contact/"]').getAttribute('href'),
        'https://casebaton.com/contact/?topic=' + key,
      );
      await widthOK();
    }
    await go('/not-a-page/', '.missing-page');
    await click('.missing-page a[href="#/"]');
    await page.waitForSelector('.desk');
    console.log(
      width,
      engine,
      'Screens, register, pilot, roles, articles, handoff and recovery passed offline.',
    );
    await done();
  }
} finally {
  await b.close();
}

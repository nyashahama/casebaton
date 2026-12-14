import { launch, isolated, url, frames, engine } from './preview.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const b = await launch();
const problems = [];
const verify = async (width, test, run) => {
  const { page: p, done } = await isolated(b, {
    viewport: { width, height: width > 850 ? 920 : 844 },
    reducedMotion: 'reduce',
  });
  try {
    const click = (s) => p.locator(s).first().click();
    const open = async (hash = '/', ready = 'main h1') => {
      await p.goto(url + '#' + hash);
      await p.locator(ready).first().waitFor();
      await frames(p);
    };
    const nav = async (name) => {
      if (width < 900 && !(await p.locator('.mobile-menu').count()))
        await click('nav [aria-label="Open menu"]');
      const trigger = p.locator('nav').getByRole('button', { name, exact: true });
      await trigger.focus();
      await trigger.press('Enter');
      await p.locator('.nav-list').waitFor();
    };
    await run(p, open, click, nav);
    await done();
    console.log(engine, width, test);
  } catch (e) {
    problems.push([width, test, e.message.slice(0, 180)]);
    await p.close();
  }
};
try {
  for (const width of [1440, 375]) {
    await verify(
      width,
      'Product deep link follows current tab and returns to Today',
      async (p, open, click, nav) => {
        await open('/product/', '[data-current="today"]');
        await click('[data-screen="finance"]');
        await p.locator('[data-current="finance"]').waitFor();
        assert.match(p.url(), /#\/product\/\?view=finance$/);
        await nav('Product');
        await click('nav a[href="#/product/"]');
        await frames(p);
        await p.locator('[data-current="today"]').waitFor({ timeout: 1800 });
        assert.ok(await p.evaluate(() => window.scrollY < 3));
      },
    );
    await verify(width, 'Team tab links respect local changes', async (p, open, click, nav) => {
      await open('/teams/clerk/', '.team-frame');
      await click('[data-role="manager"]');
      await p.locator('[data-role="manager"][aria-pressed=true]').waitFor();
      await nav('Teams');
      await click('nav a[href="#/teams/clerk/"]');
      await frames(p);
      await p.locator('[data-role="clerk"][aria-pressed=true]').waitFor({ timeout: 1800 });
      await click('nav .brand');
      await p.locator('.intro').waitFor();
      await p.goBack();
      await p.locator('[data-role="clerk"][aria-pressed=true]').waitFor();
    });
    await verify(width, 'Selecting the current route returns to the heading', async (p, open, click) => {
      await open();
      await p.locator('footer').scrollIntoViewIfNeeded();
      await click('nav .brand');
      await frames(p);
      await frames(p);
      assert.ok(
        await p.evaluate(() => scrollY < 2 && document.activeElement === document.querySelector('main')),
        'follows same-page link',
      );
    });
    await verify(width, 'Three printable walkthrough plans and enquiry handoff', async (p, open, click) => {
      await open('/contact/');
      for (const [i, topic] of ['walkthrough', 'pilot', 'security'].entries()) {
        await p.locator('.plan-pick button').nth(i).click();
        const plan = p.locator('[data-plan=' + topic + ']');
        await plan.waitFor();
        assert.ok(p.url().endsWith('/contact/?topic=' + topic));
        const target = 'https://casebaton.com/contact/?topic=' + topic;
        assert.equal(await plan.locator('.go').getAttribute('href'), target);
        const headings = await plan.locator('li b').allTextContents();
        const [download] = await Promise.all([p.waitForEvent('download'), click('.download')]);
        assert.equal(download.suggestedFilename(), 'CaseBaton-' + topic + '-agenda.html');
        const raw = readFileSync(await download.path(), 'utf8');
        assert.ok(headings.length === 3 && headings.every((t) => raw.includes(t)));
        assert.match(raw, /45 minutes/);
        assert.ok(raw.includes(target));
        const agenda = await b.newPage({ offline: true, viewport: p.viewportSize() });
        await agenda.setContent(raw);
        assert.equal(await agenda.locator('section').count(), 3);
        assert.ok(await agenda.evaluate(() => document.documentElement.scrollWidth === window.innerWidth));
        await agenda.close();
      }
      await click('nav a[href="#/contact/"]');
      await p.locator('[data-plan=walkthrough]').waitFor({ timeout: 1800 });
    });
  }
  await verify(1366, 'Repeated click, keyboard and focus dismissal', async (p, open, click) => {
    await open();
    const trigger = p.locator('nav').getByRole('button', { name: 'Product', exact: true });
    await trigger.click();
    await p.locator('.menu-panel').waitFor();
    await trigger.click();
    await p.locator('.menu-panel').waitFor({ state: 'hidden', timeout: 1600 });
    await trigger.focus();
    await trigger.press('ArrowDown');
    await p.waitForFunction(() => document.activeElement.matches('.nav-list a'), null, { timeout: 1300 });
    await p.keyboard.press('Escape');
    await p.locator('.menu-panel').waitFor({ state: 'detached' });
    assert.ok(await trigger.evaluate((n) => n === document.activeElement));
    await trigger.press('Enter');
    await p.locator('.menu-panel').waitFor();
    await p.locator('nav').getByRole('button', { name: 'Teams', exact: true }).focus();
    await p.locator('.menu-panel').waitFor({ state: 'detached', timeout: 1600 });
  });
  await verify(390, 'Phone drawer and calculator anchor', async (p, open, click, nav) => {
    await open();
    await nav('Resources');
    await click('nav a[href="#/pilot/?view=time"]');
    await p.waitForFunction(() => document.activeElement.id === 'time');
    const y = await p.locator('#time').evaluate((e) => e.getBoundingClientRect().y);
    assert.ok(y >= 74 && y < 280, 'calculator visible below menu ' + y);
    await nav('Product');
    await p.keyboard.press('Escape');
    await p.locator('.mobile-menu').waitFor({ state: 'detached' });
    assert.ok(await p.locator('nav [aria-label="Open menu"]').evaluate((n) => n === document.activeElement));
  });
} finally {
  await b.close();
}
console.log(JSON.stringify(problems));
assert.equal(problems.length, 0);

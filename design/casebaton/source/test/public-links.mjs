import { launch as chrome, root } from './preview.mjs';
import fs from 'node:fs';
const browser = await chrome(),
  notes = [];
const pages = JSON.parse(fs.readFileSync('screen/captures.json', 'utf8'));
const titles = new Map(pages.map((info) => ['https://demo.casebaton.com' + info.path, info.title]));
const queue = [
  ...new Set([
    ...titles.keys(),
    ...[
      'clerk',
      'manager',
      'booker',
      'practice',
      'surgeon',
      'anaesthetist',
      'pharmacy',
      'finance',
      'admin',
    ].map((role) => 'https://demo.casebaton.com/' + role),
    ...['walkthrough', 'pilot', 'security'].map((topic) => 'https://casebaton.com/contact/?topic=' + topic),
    'https://demo.casebaton.com/',
    'https://casebaton.com/legal/terms/',
    'https://casebaton.com/',
    'https://casebaton.com/legal/privacy/',
  ]),
];
async function check() {
  while (queue.length) {
    const url = queue.shift();
    const p = await browser.newPage({ viewport: { width: 1100, height: 760 }, reducedMotion: 'reduce' });
    await p.route('**/*', (r) =>
      r.request().method() === 'GET' && /^https:\/\/(demo\.)?casebaton\.com\//.test(r.request().url())
        ? r.continue()
        : r.abort(),
    );
    try {
      const res = await p.goto(url, { waitUntil: 'domcontentloaded', timeout: 16000 });
      await p.locator('h1').first().waitFor({ timeout: 9000 });
      if (url.includes('?topic'))
        await p.waitForFunction(
          () =>
            document.querySelector('input[name=topic]:checked')?.value ===
            new URLSearchParams(location.search).get('topic'),
          null,
          { timeout: 5500 },
        );
      const item = await p.evaluate(() => ({
        address: location.href,
        title: document.title,
        heading: document.querySelector('h1')?.textContent || '',
        selected: [
          ...document.querySelectorAll(
            'input[type="radio"]:checked,button[aria-pressed="true"],[aria-checked="true"],.choice.selected',
          ),
        ].map((n) => n.closest('label')?.innerText || n.innerText || n.value),
      }));
      if (titles.has(url) && titles.get(url) !== item.heading)
        throw Error('Expected ' + titles.get(url) + ', got ' + item.heading);
      notes.push({ requested: url, status: res.status(), ...item });
      console.log(res.status(), url, item.title.slice(0, 90), item.selected?.slice(0, 1));
    } catch (e) {
      notes.push({ url, error: e.message.slice(0, 100) });
      console.log('check', url, e.message.slice(0, 140));
    } finally {
      await p.close();
    }
  }
}
await Promise.all([check(), check()]);
await browser.close();
fs.mkdirSync(root + '/review/checks', { recursive: true });
fs.writeFileSync(
  root + '/review/checks/public-links.json',
  JSON.stringify(
    notes.sort((a, b) => String(a.requested).localeCompare(b.requested)),
    null,
    2,
  ) + '\n',
);
if (notes.some((item) => item.status !== 200)) process.exitCode = 1;

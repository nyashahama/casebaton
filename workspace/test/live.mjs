import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { chromium } from '../../staffweb/node_modules/playwright-core/index.mjs';

const origin = process.env.STAFF_URL;
const files = process.env.STAFF_FILES;
const accounts = JSON.parse(await readFile(files + '/accounts.json'));
const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN });

async function signIn(username, width) {
  const page = await browser.newPage({ viewport: { width, height: 850 } });
  await page.goto(origin + '/');
  await page.getByRole('heading', { name: 'Sign in to CaseBaton' }).waitFor();
  await page.getByLabel('Username').fill(username);
  await page.getByLabel('Password', { exact: true }).fill(accounts[username]);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.waitForURL(origin + (({ liaison: '/practice', supervisor: '/manager' }[username] ?? '/clerk')));
  return page;
}

try {
  for (const width of [1280, 390]) {
    const page = await signIn('clerk', width);
    const response = await page.request.get(origin + '/v1/facilities/F1/workspace');
    assert.equal(response.status(), 200);
    assert.equal(response.headers()['cache-control'], 'no-store');
    const directory = await response.json();
    const caseId = directory.cases.find(item => item.label === 'W1').id;
    await page.goto(origin + '/clerk/worklist');
    await page.getByRole('heading', { name: 'Worklist', exact: true }).waitFor();
    const overflow = await page.evaluate(() => ({
      viewport: innerWidth,
      document: document.documentElement.scrollWidth,
      elements: [...document.querySelectorAll('main *')].filter((element) =>
        element.getBoundingClientRect().right > innerWidth + 1).slice(0, 8).map((element) => element.className),
    }));
    if (overflow.document > overflow.viewport && process.env.STAFF_SCREENSHOTS) {
      await page.screenshot({ path: process.env.STAFF_SCREENSHOTS + `/workspace-overflow-${width}.png` });
    }
    assert.ok(overflow.document <= overflow.viewport, JSON.stringify(overflow));
    assert.equal(await page.evaluate(() => sessionStorage.length), 0);
    if (process.env.STAFF_SCREENSHOTS) await page.screenshot({ path: process.env.STAFF_SCREENSHOTS + `/workspace-${width}.png` });
    await page.goto(origin + '/admin');
    await page.waitForURL(origin + '/clerk');

    if (width === 1280) {
      await page.goto(origin + '/clerk/reserve');
      await page.getByLabel('Case', { exact: true }).selectOption(caseId);
      await page.getByRole('button', { name: 'Review permission' }).click();
      await page.getByLabel('Respondent reference').fill('WITNESS-1');
      await page.getByLabel('Authority reference').fill('AUTHORITY-1');
      await page.getByLabel('Verified channel reference').fill('PHONE-CHECK-1');
      await page.getByRole('button', { name: 'Record permission' }).click();
      await page.getByText('Permission recorded.', { exact: true }).waitFor();
      await page.reload();
      await page.getByLabel('Case', { exact: true }).selectOption(caseId);
      await page.getByRole('button', { name: 'Review permission' }).click();
      await page.getByText('opted in', { exact: true }).waitFor();

      await page.goto(origin + '/clerk/lists/import');
      await page.getByLabel('Manifest (JSON)').setInputFiles(files + '/revision-7/manifest.json');
      await page.getByLabel('Roster (CSV)').setInputFiles(files + '/revision-7/roster.csv');
      await page.getByRole('button', { name: 'Upload list' }).click();
      await page.getByText('Revision 7 · published', { exact: false }).waitFor();
      await page.getByRole('link', { name: 'Open theatre lists' }).click();
      await page.getByText('W1', { exact: true }).waitFor();
    }
    await page.close();
  }

  const liaison = await signIn('liaison', 390);
  const task = liaison.getByRole('button', { name: /Verify funding.*W1/ });
  await task.click();
  await liaison.getByLabel('Source issuer').fill('SCHEME1');
  if (process.env.STAFF_SCREENSHOTS) await liaison.screenshot({ path: process.env.STAFF_SCREENSHOTS + '/workspace-funding.png' });
  await liaison.getByLabel('Source record reference').fill('WORKSPACE-APP-1');
  // The check time defaults to the current minute in the facility's zone.
  assert.match(await liaison.getByLabel('Checked at').inputValue(), /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);
  await liaison.getByText('I checked that the source record applies to these booking details.', { exact: true }).click();
  const reply = liaison.waitForResponse(result => result.url().endsWith('/evidence') && result.request().method() === 'POST');
  await liaison.getByRole('button', { name: 'Save evidence' }).click();
  const result = await reply;
  assert.equal(result.status(), 200, await result.text());
  await liaison.goto(origin + '/practice/done');
  await liaison.getByRole('button', { name: /Verify funding.*W1/ }).waitFor();
  const caseId = (await result.json()).caseId;
  const caseData = await (await liaison.request.get(origin + '/v1/facilities/F1/cases/' + caseId)).json();
  assert.equal(caseData.fundingStatus, 'verified');
  assert.ok(caseData.evidence.some(evidence => evidence.sourceRef === 'WORKSPACE-APP-1'));
  await liaison.close();
  const supervisor = await signIn('supervisor', 390);
  for (const pathname of ['/surgeon', '/anaesthetist', '/pharmacy', '/pharmacy/schedule']) {
    await supervisor.goto(origin + pathname);
    await supervisor.locator('main h1').waitFor();
    assert.equal(new URL(supervisor.url()).pathname, pathname);
  }
  await supervisor.close();
  console.log('PASS workspace sign-in and role access at desktop and mobile widths, reserve permission, funding save and resolved readback');
} finally {
  await browser.close();
}

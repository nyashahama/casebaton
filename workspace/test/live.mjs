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
  await page.getByRole('heading', { name: 'Staff sign-in' }).waitFor();
  await page.getByLabel('Username').fill(username);
  await page.getByLabel('Password').fill(accounts[username]);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.waitForURL(origin + (username === 'liaison' ? '/practice' : '/clerk'));
  return page;
}

try {
  for (const width of [1280, 390]) {
    const page = await signIn('clerk', width);
    const response = await page.request.get(origin + '/v1/facilities/F1/workspace');
    assert.equal(response.status(), 200);
    const directory = await response.json();
    const caseId = directory.cases.find(item => item.label === 'W1').id;
    await page.goto(origin + '/clerk/worklist');
    await page.getByRole('heading', { name: 'Worklist', exact: true }).waitFor();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    assert.equal(await page.evaluate(() => sessionStorage.length), 0);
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

      const session = await (await page.request.get(origin + '/v1/session')).json();
      const manifest = await readFile(files + '/revision-7/manifest.json');
      const roster = await readFile(files + '/revision-7/roster.csv');
      const submission = await page.request.post(origin + '/v1/facilities/F1/imports', {
        headers: { 'X-CSRF-Token': session.csrfToken, 'Idempotency-Key': 'live-browser-test-import' },
        multipart: {
          manifest: { name: 'manifest.json', mimeType: 'application/json', buffer: manifest },
          roster: { name: 'roster.csv', mimeType: 'text/csv', buffer: roster },
        },
      });
      assert.equal(submission.status(), 202, await submission.text());
      const { statusUrl } = await submission.json();
      let status = 'received';
      for (let attempt = 0; attempt < 60 && status === 'received'; attempt++) {
        await new Promise(resolve => setTimeout(resolve, 100));
        status = (await (await page.request.get(origin + statusUrl)).json()).state;
      }
      assert.equal(status, 'published');
    }
    if (process.env.STAFF_SCREENSHOTS) await page.screenshot({ path: process.env.STAFF_SCREENSHOTS + `/workspace-${width}.png` });
    await page.close();
  }

  const liaison = await signIn('liaison', 390);
  const task = liaison.getByRole('button', { name: /Verify funding.*W1/ });
  await task.click();
  await liaison.getByLabel('Source issuer').fill('SCHEME1');
  await liaison.getByLabel('Source record reference').fill('WORKSPACE-APP-1');
  await liaison.getByLabel('Observed at').fill(new Date(Date.now() - 60_000).toISOString());
  await liaison.getByRole('checkbox', { name: /I checked that the source record applies/ }).check();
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
  console.log('PASS workspace sign-in and role access at desktop and mobile widths, reserve permission, funding save and resolved readback');
} finally {
  await browser.close();
}

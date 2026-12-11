import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from '../../staffweb/node_modules/playwright-core/index.mjs';

const origin = process.env.STAFF_URL;
const files = process.env.STAFF_FILES;
const mailDir = process.env.STAFF_MAIL;
assert.ok(mailDir, 'Set STAFF_MAIL to the rehearsal outbox directory.');
const accounts = JSON.parse(await readFile(files + '/accounts.json'));
const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN });
const facilityZone = 'Africa/Johannesburg';

const homePath = {
  clerk: '/clerk',
  liaison: '/practice',
  booker: '/booker',
  supervisor: '/manager',
  manager: '/manager',
  surgeon: '/surgeon',
  anaesthetist: '/anaesthetist',
  pharmacy: '/pharmacy',
  finance: '/finance',
  admin: '/admin',
};

async function signIn(username, width = 1280) {
  const context = await browser.newContext({
    viewport: { width, height: 900 },
    timezoneId: 'America/New_York',
  });
  const page = await context.newPage();
  page.setDefaultTimeout(15_000);
  const pageErrors = [];
  page.on('pageerror', (err) => pageErrors.push(err.message));
  page._pageErrors = pageErrors;
  await page.goto(origin + '/');
  await page.getByRole('heading', { name: 'Sign in to CaseBaton' }).waitFor();
  await page.getByLabel('Username').fill(username);
  await page.getByLabel('Password', { exact: true }).fill(accounts[username]);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.waitForURL(origin + (homePath[username] ?? '/clerk'));
  return page;
}

// Moving between pages keeps the current page on screen until the next one has loaded.
async function assertPagesStayOnScreen(page, paths) {
  await page.waitForFunction(() => document.querySelector('main h1') && !document.querySelector('main')?.innerText.includes('Loading workspace'));
  await page.evaluate(() => {
    window.__blanked = [];
    new MutationObserver(() => {
      if (document.querySelector('main')?.innerText.includes('Loading workspace')) window.__blanked.push(location.pathname);
    }).observe(document.body, { childList: true, subtree: true, characterData: true });
  });
  for (const path of paths) {
    await page.locator(`a[href="${path}"]`).first().click();
    await page.waitForFunction((to) => location.pathname === to && !document.querySelector('.route-progress'), path);
  }
  assert.deepEqual(await page.evaluate(() => window.__blanked), [], 'A page change blanked the workspace while loading.');
}

async function closePage(page) {
  assert.deepEqual(page._pageErrors, [], `Unhandled page errors: ${page._pageErrors.join('; ')}`);
  await page.context().close();
}

const facilityClock = new Intl.DateTimeFormat('en-CA', {
  timeZone: facilityZone, year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
});

function localInput(instant, withSeconds = false) {
  const parts = facilityClock.formatToParts(instant);
  const get = (k) => parts.find((p) => p.type === k).value;
  const minute = `${get('year')}-${get('month')}-${get('day')}T${get('hour')}:${get('minute')}`;
  return withSeconds && get('second') !== '00' ? `${minute}:${get('second')}` : minute;
}

const dateInput = (instant) => localInput(instant).slice(0, 10);

async function deliveredInvitation(recipient, existingMail) {
  const deadline = Date.now() + 15_000;
  do {
    const names = (await readdir(mailDir)).filter((name) => name.endsWith('.eml') && !existingMail.has(name));
    for (const name of names) {
      const raw = await readFile(`${mailDir}/${name}`, 'utf8');
      const boundary = raw.indexOf('\r\n\r\n');
      if (boundary < 0) continue;
      const headers = raw.slice(0, boundary);
      const body = raw.slice(boundary + 4);
      const lines = headers.split('\r\n');
      if (lines.includes(`To: ${recipient}`) && lines.some((line) => line.startsWith("Subject: You're invited to CaseBaton at "))) {
        assert.ok(body.includes(`Use the account registered to ${recipient}.`), 'Invitation body must identify the intended account.');
        assert.match(body, /https?:\/\/[^\s]+\/auth\/login\r\n/, 'Invitation body must contain the hospital sign-in link.');
        return;
      }
    }
    await delay(250);
  } while (Date.now() < deadline);
  assert.fail(`No new invitation to ${recipient} reached the rehearsal outbox.`);
}

async function writeRosterBundle(name, revision, rows, baseManifest, extractedAt = new Date(Date.now() - 5_000)) {
  const dir = `${files}/${name}`;
  await mkdir(dir, { recursive: true });
  const header = 'bookingId,caseId,patientIssuer,patientId,roomId,surgeonId,startsAt,endsAt,procedure,side,state';
  const csv = [header, ...rows.map((r) => r.join(','))].join('\n') + '\n';
  const raw = Buffer.from(csv, 'utf8');
  await writeFile(`${dir}/roster.csv`, raw);
  const manifest = {
    ...baseManifest,
    fileId: `${baseManifest.sessionId}-${revision}`,
    revision,
    extractedAt: extractedAt.toISOString(),
    rowCount: rows.length,
    sha256: crypto.createHash('sha256').update(raw).digest('hex'),
  };
  await writeFile(`${dir}/manifest.json`, JSON.stringify(manifest, null, 2) + '\n');
  return dir;
}

async function verifyOpeningEvidence(page, url, caseId, openingId, kind, issuer, ref) {
  await page.goto(origin + url);
  if (url === '/pharmacy') {
    await page.getByRole('combobox', { name: 'Case reference' }).selectOption(caseId);
  }
  const kindSelect = page.getByLabel('Verification kind');
  if (await kindSelect.count()) {
    await kindSelect.selectOption(kind);
  }
  const targetSelect = page.getByLabel('Target');
  await targetSelect.selectOption(`opening:${openingId}`);
  await page.getByLabel('Source issuer').fill(issuer);
  await page.getByLabel('Source record reference').fill(ref);
  await page.getByLabel('Checked at').fill(localInput(Date.now() - 60_000));
  await page.getByText('I checked that the source record applies to these booking details.', { exact: true }).click();
  const reply = page.waitForResponse((res) => res.url().endsWith('/evidence') && res.request().method() === 'POST');
  await page.getByRole('button', { name: 'Save evidence' }).click();
  const res = await reply;
  assert.equal(res.status(), 200, `Evidence save failed (${kind} on ${caseId}): ${await res.text()}`);
  const submitted = res.request().postDataJSON();
  assert.equal(submitted.openingId, openingId);
  assert.equal(submitted.kind, kind);
  await page.getByRole('button', { name: 'Record another check', exact: true }).waitFor();
}

async function registerCaseAndCheckReceipt(page, base, reference, priority = 'routine') {
  const waitingRef = `W-${reference}`;
  await page.getByLabel('Patient number issuer').fill('H1');
  await page.getByLabel('Patient number', { exact: true }).fill(`P-${reference}-1`);
  await page.getByLabel('Hospital episode reference').fill(`C-${reference}-1`);
  await page.getByLabel('Side').selectOption('left');
  await page.getByLabel('Funding plan reference').fill('A');
  await page.getByLabel('Clinical priority').selectOption(priority);
  await page.getByLabel('On the waiting list since').fill(localInput(new Date(Date.now() - 10 * 86400_000)));
  await page.getByLabel('Waiting-list reference').fill(waitingRef);
  await page.getByLabel('Clinical owner').selectOption({ label: 'supervisor' });
  await page.getByLabel('Funding liaison').selectOption({ label: 'liaison' });
  await page.getByLabel('Source record reference').fill(`INTAKE-CASE-${reference}`);
  const caseReply = page.waitForResponse((res) => res.url().endsWith('/cases') && res.request().method() === 'POST');
  await page.getByRole('button', { name: 'Register patient and case' }).click();
  const { caseId } = await (await caseReply).json();
  const receipt = page.getByRole('status').filter({ hasText: 'Case registered.' });
  const openCase = receipt.getByRole('link', { name: 'Open case', exact: true });
  const assignedTasks = receipt.getByRole('link', { name: 'View assigned tasks', exact: true });
  const casePath = await openCase.getAttribute('href');
  assert.equal(casePath, `${base}/cases/${caseId}`);
  assert.equal(await assignedTasks.getAttribute('href'), `${base}/cases/${caseId}/tasks`);
  if (process.env.STAFF_SCREENSHOTS) {
    await receipt.screenshot({ path: `${process.env.STAFF_SCREENSHOTS}/intake-receipt-${reference}.png` });
  }
  const casePage = await page.context().newPage();
  await casePage.goto(origin + casePath);
  await casePage.getByRole('heading', { name: waitingRef, exact: true }).waitFor();
  await casePage.close();

  await assignedTasks.click();
  await page.getByRole('heading', { name: 'Assigned tasks', exact: true }).waitFor();
  await page.getByText(waitingRef, { exact: true }).waitFor();
  await page.getByText('No tasks have been created for this case yet.').waitFor();
  await page.getByText('Lerato N.', { exact: true }).waitFor();
  await page.getByText('Anele D.', { exact: true }).waitFor();
  if (process.env.STAFF_SCREENSHOTS) {
    await page.locator('main').screenshot({ path: `${process.env.STAFF_SCREENSHOTS}/intake-tasks-${reference}.png` });
  }
  return caseId;
}
async function recordCollection(finance, postingRef, amount, date, ledgerRef) {
  await finance.getByRole('button', { name: 'Record collection' }).click();
  const dialog = finance.getByRole('dialog');
  await dialog.getByLabel('Posting reference').fill(postingRef);
  await dialog.getByLabel('Amount (ZAR)').fill(amount);
  await dialog.getByLabel('Posting date').fill(date);
  await dialog.getByLabel('Ledger record reference').fill(ledgerRef);
  await dialog.getByRole('button', { name: 'Record collection' }).click();
  await finance.getByText(postingRef, { exact: true }).waitFor();
}

async function settleCollection(finance, postingRef, date, ledgerRef) {
  const posting = finance.locator('.row', { has: finance.getByText(postingRef, { exact: true }) });
  await posting.getByRole('button', { name: 'Record settlement' }).click();
  const dialog = finance.getByRole('dialog');
  await dialog.getByLabel('Settlement date').fill(date);
  await dialog.getByLabel('Ledger record reference').fill(ledgerRef);
  await dialog.getByRole('button', { name: 'Record settlement' }).click();
  await posting.getByText(`Settled on ${date}`, { exact: true }).waitFor();
}

try {
  // 1. Responsive layout, sessionStorage safety, access boundary, reserve permission & FR-01 list publish
  let w1Id = '';
  let w2Id = '';
  let wUrgId = '';
  const baseManifest = JSON.parse(await readFile(files + '/revision-7/manifest.json', 'utf8'));
  const baseCsvLines = (await readFile(files + '/revision-7/roster.csv', 'utf8')).trim().split('\n');
  const w1RowCols = baseCsvLines[1].split(','); // [B440,C731,H1,P4,R1,DR4,start,end,CATARACT,left,booked]
  const destinationStarts = Date.parse(w1RowCols[6]);

  for (const width of [1280, 390]) {
    const page = await signIn('clerk', width);
    if (width === 1280) {
      const directoryRoute = '**/v1/facilities/*/workspace*';
      const { promise, resolve } = Promise.withResolvers();
      await page.route(directoryRoute, async (route) => { await promise; await route.continue(); });
      try {
        await page.reload();
        await page.getByText('Loading workspace', { exact: true }).waitFor();
        assert.equal(await page.getByLabel('Current time').count(), 0);
      } finally {
        resolve();
        await page.unrouteAll({ behavior: 'wait' });
      }
      await page.getByLabel('Current time').waitFor();
    }
    const response = await page.request.get(origin + '/v1/facilities/F1/workspace');
    assert.equal(response.status(), 200);
    assert.equal(response.headers()['cache-control'], 'no-store');
    const session = await page.request.get(origin + '/v1/session');
    assert.ok(session.ok(), await session.text());
    assert.equal((await session.json()).timeZone, facilityZone);
    const directory = await response.json();
    w1Id = directory.cases.find((item) => item.label === 'W1').id;
    w2Id = directory.cases.find((item) => item.label === 'W2').id;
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
      // FR-06: Reserve permission opt-in and withdrawal
      await page.goto(origin + '/clerk/reserve');
      await page.getByLabel('Case', { exact: true }).selectOption(w1Id);
      await page.getByRole('button', { name: 'Review permission' }).click();
      await page.getByLabel('Respondent reference').fill('WITNESS-1');
      await page.getByLabel('Authority reference').fill('AUTHORITY-1');
      await page.getByLabel('Verified channel reference').fill('PHONE-CHECK-1');
      await page.getByRole('button', { name: 'Record permission' }).click();
      await page.getByText('Permission recorded.', { exact: true }).waitFor();
      await page.reload();
      await page.getByLabel('Case', { exact: true }).selectOption(w1Id);
      await page.getByRole('button', { name: 'Review permission' }).click();
      await page.getByText('opted in', { exact: true }).waitFor();

      // Test FR-06 withdrawal on W1 and opt-in on W2
      await page.getByLabel('Decision').selectOption('withdrawn');
      await page.getByLabel('Respondent reference').fill('WITNESS-W1-WD');
      await page.getByLabel('Authority reference').fill('AUTHORITY-W1-WD');
      await page.getByRole('button', { name: 'Record permission' }).click();
      await page.getByText('Permission recorded.', { exact: true }).waitFor();
      await page.getByText('withdrawn', { exact: true }).waitFor();

      await page.getByLabel('Case', { exact: true }).selectOption(w2Id);
      await page.getByRole('button', { name: 'Review permission' }).click();
      await page.getByLabel('Decision').selectOption('opted_in');
      await page.getByLabel('Respondent reference').fill('WITNESS-W2');
      await page.getByLabel('Authority reference').fill('AUTHORITY-W2');
      await page.getByLabel('Verified channel reference').fill('PHONE-W2');
      await page.getByRole('button', { name: 'Record permission' }).click();
      await page.getByText('Permission recorded.', { exact: true }).waitFor();

      // FR-01: Verified intake (new staffed session S-PAST-E2E + urgent waiting patient W-URG + waiting observation)
      await page.goto(origin + '/clerk/lists/intake');
      await page.getByRole('heading', { name: 'Register from the hospital record' }).waitFor();
      await page.getByRole('radio', { name: 'Staffed session' }).click();
      const pastStart = new Date(Date.now() - 3 * 3600_000);
      const pastEnd = new Date(Date.now() - 1 * 3600_000);
      await page.getByLabel('Session reference').fill('S-PAST-E2E');
      await page.getByLabel('Room').selectOption('R2');
      await page.getByLabel('Surgeon').selectOption('DR4');
      await page.getByLabel('Starts').fill(localInput(pastStart));
      await page.getByLabel('Ends').fill(localInput(pastEnd));
      await page.getByLabel('Source record reference').fill('INTAKE-SESSION-1');
      await page.getByRole('button', { name: 'Register session' }).click();
      await page.getByText('Session registered.', { exact: false }).waitFor();

      await page.getByRole('radio', { name: 'Patient and case' }).click();
      wUrgId = await registerCaseAndCheckReceipt(page, '/clerk', 'URG', 'urgent');
      await page.goto(origin + '/clerk/lists/intake');

      await page.getByRole('radio', { name: 'Waiting-list check' }).click();
      await page.locator('main').getByLabel('Case').selectOption(wUrgId);
      await page.getByLabel('Hospital episode reference').fill('C-URG-1');
      await page.getByLabel('Waiting-list reference').fill('W-URG');
      await page.getByLabel('Source record reference').fill('INTAKE-WAIT-URG');
      await page.getByRole('button', { name: 'Record waiting-list check' }).click();
      await page.getByText('Waiting-list entry verified.', { exact: false }).waitFor();

      // Opt in W-URG for earlier dates
      await page.goto(origin + '/clerk/reserve');
      await page.getByLabel('Case', { exact: true }).selectOption(wUrgId);
      await page.getByRole('button', { name: 'Review permission' }).click();
      await page.getByLabel('Respondent reference').fill('WITNESS-URG');
      await page.getByLabel('Authority reference').fill('AUTHORITY-URG');
      await page.getByLabel('Verified channel reference').fill('PHONE-URG');
      await page.getByRole('button', { name: 'Record permission' }).click();
      await page.getByText('Permission recorded.', { exact: true }).waitFor();

      // FR-01: Upload valid revision 7
      await page.goto(origin + '/clerk/lists/import');
      await page.getByLabel('Manifest (JSON)').setInputFiles(files + '/revision-7/manifest.json');
      await page.getByLabel('Roster (CSV)').setInputFiles(files + '/revision-7/roster.csv');
      await page.getByRole('button', { name: 'Upload list' }).click();
      await page.getByText('Revision 7 · published', { exact: false }).waitFor();
      await page.getByRole('link', { name: 'Open theatre lists' }).click();
      await page.getByText(/Version 7 · checked \w+ \d+ \w+ · \d{2}:\d{2}/).waitFor();
      await page.getByText('W1', { exact: true }).waitFor();
      await page.goto(origin + `/clerk/cases/${w1Id}/tasks`);
      await page.getByRole('button', { name: /Verify funding.*\bW1\b/ }).first().waitFor();
      assert.equal(await page.getByRole('button', { name: /Verify funding.*\bW2\b/ }).count(), 0);
    }
    await closePage(page);
  }

  const liaisonMobile = await signIn('liaison', 390);
  const task = liaisonMobile.getByRole('button', { name: /Verify funding.*W1/ });
  await task.click();
  await liaisonMobile.getByLabel('Source issuer').fill('SCHEME1');
  if (process.env.STAFF_SCREENSHOTS) await liaisonMobile.screenshot({ path: process.env.STAFF_SCREENSHOTS + '/workspace-funding.png' });
  await liaisonMobile.getByLabel('Source record reference').fill('WORKSPACE-APP-1');
  // The check time defaults to the current minute in the facility's zone.
  const checkedAt = liaisonMobile.getByLabel('Checked at');
  assert.ok([localInput(Date.now()), localInput(Date.now() - 60_000)].includes(await checkedAt.inputValue()));
  const verifiedAt = Math.floor((Date.now() - 60_000) / 60_000) * 60_000;
  await checkedAt.fill(localInput(verifiedAt));
  await liaisonMobile.getByText('I checked that the source record applies to these booking details.', { exact: true }).click();
  const reply = liaisonMobile.waitForResponse(result => result.url().endsWith('/evidence') && result.request().method() === 'POST');
  await liaisonMobile.getByRole('button', { name: 'Save evidence' }).click();
  const result = await reply;
  assert.equal(result.status(), 200, await result.text());
  assert.equal(Date.parse(result.request().postDataJSON().observedAt), verifiedAt, 'Facility-local entry must submit the exact instant.');
  await liaisonMobile.goto(origin + '/practice/done');
  await liaisonMobile.getByRole('button', { name: /Verify funding.*W1/ }).waitFor();
  const caseId = (await result.json()).caseId;
  assert.equal(caseId, w1Id);
  const caseData = await (await liaisonMobile.request.get(origin + '/v1/facilities/F1/cases/' + caseId)).json();
  assert.equal(caseData.fundingStatus, 'verified');
  assert.ok(caseData.evidence.some((ev) => ev.sourceRef === 'WORKSPACE-APP-1'));
  await closePage(liaisonMobile);

  // 3. FR-01 invalid row rejection + missing-booking detection (rev 9) + explicit release publication (rev 10 cancelling W1 on S11)
  const clerk = await signIn('clerk', 1280);
  await assertPagesStayOnScreen(clerk, ['/clerk/worklist', '/clerk/lists', '/clerk/moves', '/clerk']);
  await clerk.goto(origin + '/clerk/lists/import');
  await clerk.getByLabel('Manifest (JSON)').setInputFiles(files + '/revision-8/manifest.json');
  await clerk.getByLabel('Roster (CSV)').setInputFiles(files + '/revision-8/roster.csv');
  await clerk.getByRole('button', { name: 'Upload list' }).click();
  await clerk.getByText('Revision 8 · rejected', { exact: false }).waitFor();

  const missingDir = await writeRosterBundle('revision-9-missing', 9, [], baseManifest, new Date(Date.now() - 5_000));
  await clerk.goto(origin + '/clerk/lists/import');
  await clerk.getByLabel('Manifest (JSON)').setInputFiles(missingDir + '/manifest.json');
  await clerk.getByLabel('Roster (CSV)').setInputFiles(missingDir + '/roster.csv');
  await clerk.getByRole('button', { name: 'Upload list' }).click();
  await clerk.getByText('Revision 9 · published', { exact: false }).waitFor();

  // Wait briefly so revision 10 extractedAt is strictly >= the missing_booking source_issue opened_at
  const cancelDir = await writeRosterBundle('revision-10-cancel', 10, [[
    w1RowCols[0], w1RowCols[1], w1RowCols[2], w1RowCols[3], w1RowCols[4], 'DR4',
    w1RowCols[6], w1RowCols[7], 'CATARACT', 'left', 'cancelled',
  ]], baseManifest, new Date());
  await clerk.goto(origin + '/clerk/lists/import');
  await clerk.getByLabel('Manifest (JSON)').setInputFiles(cancelDir + '/manifest.json');
  await clerk.getByLabel('Roster (CSV)').setInputFiles(cancelDir + '/roster.csv');
  await clerk.getByRole('button', { name: 'Upload list' }).click();
  await clerk.getByText('Revision 10 · published', { exact: false }).waitFor();
  await closePage(clerk);

  // 4. FR-02: Source issue reconciliation + verified identity link lookup & replacement as booker (source owner)
  const bookerEx = await signIn('booker', 1280);
  await bookerEx.goto(origin + '/booker/exceptions');
  await bookerEx.getByRole('button', { name: 'Review', exact: true }).first().click();
  await bookerEx.getByLabel('Source reference').fill('RECON-REV-9');
  await bookerEx.getByRole('button', { name: 'Save source issue action' }).click();
  await bookerEx.getByText('No unresolved source issues assigned to you', { exact: true }).waitFor();

  // Verified identity link lookup & replacement (replace C731 with C731-REPL)
  await bookerEx.getByLabel('Identity kind').selectOption('case');
  await bookerEx.getByLabel('Issuer').fill('theatre');
  await bookerEx.getByLabel('External key').fill('C731');
  await bookerEx.getByRole('button', { name: 'Look up identity link' }).click();
  await bookerEx.getByLabel('Replacement external key').fill('C731-REPL');
  await bookerEx.getByLabel('Verification reference').fill('ID-VERIFY-1');
  await bookerEx.getByRole('button', { name: 'Replace identity link' }).click();
  await bookerEx.getByText('Replaced C731 with C731-REPL', { exact: false }).waitFor();

  // The published cancellation creates an assigned follow-up for the source owner.
  await bookerEx.goto(origin + '/manager/worklist');
  const followUp = bookerEx.getByRole('button', { name: /Follow up with released patient.*\bW1\b/ });
  await followUp.click();
  await bookerEx.getByLabel('Witnessed follow-up reference').fill('RELEASE-FOLLOW-UP-W1');
  await bookerEx.getByRole('button', { name: 'Resolve follow-up' }).click();
  await bookerEx.getByRole('dialog').getByText('Resolved', { exact: true }).waitFor();
  await closePage(bookerEx);

  // 5. FR-04 & FR-05: Duty, handover, released booking follow-up, staffed opening approval, withdrawal & re-approval
  const manager = await signIn('manager', 1280);
  await manager.goto(origin + '/manager/duty');
  await manager.getByRole('button', { name: 'Assign' }).first().click();
  await manager.getByRole('button', { name: 'Save', exact: true }).click();
  await manager.locator('textarea.handover').fill('Theatre 1 released W1. Check W1-UNKNOWN before calling.');
  await manager.getByRole('button', { name: 'Save handover note' }).click();
  await manager.getByText('Saved by Nomsa B.', { exact: false }).waitFor();
  await manager.goto(origin + '/manager');
  const handover = manager.getByRole('region', { name: /Shift handover/ });
  await handover.getByRole('link', { name: 'W1', exact: true }).waitFor();
  assert.equal(await handover.getByRole('link').count(), 1);
  assert.equal(await handover.getByRole('link').getAttribute('href'), '/manager/cases/' + w1Id);

  await manager.goto(origin + '/manager/releases');
  const release = manager.locator('.row').filter({ hasText: /W1 cancel/ });
  await release.getByText('Follow-up with Sipho K.: resolved', { exact: true }).waitFor();

  // Approve opening #1, then withdraw it (FR-05), then approve replacement opening #2
  await release.getByRole('button', { name: 'Approve staffed time' }).click();
  await manager.getByLabel('Staffing and resource check reference').fill('STAFF-CHECK-1');
  await manager.getByRole('button', { name: 'Approve opening' }).click();
  await manager.getByText(/^Staffed opening approved for S11/).waitFor();

  await manager.getByRole('button', { name: 'Withdraw', exact: true }).first().click();
  await manager.getByLabel('Withdrawal reason').fill('Temporary staffing check');
  await manager.getByRole('button', { name: 'Withdraw opening' }).click();
  await manager.getByText('Opening withdrawn.', { exact: true }).waitFor();
  await release.getByText('Opening withdrawn', { exact: true }).waitFor();

  await release.getByRole('button', { name: 'Approve staffed time' }).click();
  await manager.getByLabel('Staffing and resource check reference').fill('STAFF-CHECK-2');
  const openingReply = manager.waitForResponse((res) => res.url().endsWith('/openings') && res.request().method() === 'POST');
  await manager.getByRole('button', { name: 'Approve opening' }).click();
  const openingRes = await openingReply;
  assert.equal(openingRes.status(), 201, await openingRes.text());
  const { openingId } = await openingRes.json();
  assert.ok(openingId, 'Expected the replacement staffed opening ID.');
  await manager.getByText(/^Staffed opening approved for S11/).waitFor();
  await closePage(manager);

  const clerkOffer = await signIn('clerk', 1280);
  await clerkOffer.goto(origin + '/clerk/openings');
  const openingPath = `/clerk/openings/${openingId}`;
  await clerkOffer.locator(`a[href="${openingPath}"]`).click();
  const urgRow = clerkOffer.locator('.row.cand', { has: clerkOffer.getByText('W-URG', { exact: true }) });
  const w2Row = clerkOffer.locator('.row.cand', { has: clerkOffer.getByText('W2', { exact: true }) });
  const readinessReply = clerkOffer.waitForResponse((res) => res.url().endsWith('/readiness-requests') && res.request().method() === 'POST');
  await urgRow.getByRole('button', { name: /^Request .*funding/i }).click();
  const readinessRes = await readinessReply;
  assert.ok(readinessRes.ok(), await readinessRes.text());
  const readiness = await readinessRes.json();
  assert.equal(readiness.caseId, wUrgId);
  assert.equal(readiness.openingId, openingId);
  const fundingTask = readiness.requests.find(({ kind }) => kind === 'funding');
  assert.ok(fundingTask?.taskId, 'Expected the opening-scoped funding task.');
  await urgRow.getByText(/^Requested: /).waitFor();

  // 6. FR-03 & FR-07: Opening-scoped readiness evidence recorded by EACH real specialist role (liaison, surgeon, anaesthetist, pharmacy!)
  const liaison = await signIn('liaison', 1280);
  await liaison.goto(origin + `/practice/tasks/${fundingTask.taskId}`);
  const saveFunding = liaison.waitForResponse((res) => res.url().endsWith('/evidence') && res.request().method() === 'POST');
  await liaison.getByLabel('Source issuer').fill('SCHEME1');
  await liaison.getByLabel('Source record reference').fill('FUND-URG-OPEN');
  await liaison.getByText('I checked that the source record applies to these booking details.', { exact: true }).click();
  await liaison.getByRole('button', { name: 'Save evidence' }).click();
  const savedFunding = await saveFunding;
  assert.equal(savedFunding.status(), 200, await savedFunding.text());
  assert.equal(savedFunding.request().postDataJSON().openingId, openingId);
  await liaison.getByText('Done. The evidence or follow-up is recorded with the case.', { exact: true }).waitFor();
  await verifyOpeningEvidence(liaison, `/practice/cases/${w2Id}`, w2Id, openingId, 'funding', 'SCHEME1', 'FUND-W2-OPEN');
  await closePage(liaison);

  const surgeon = await signIn('surgeon', 1280);
  await verifyOpeningEvidence(surgeon, `/surgeon/cases/${wUrgId}`, wUrgId, openingId, 'clinical', 'theatre', 'CLIN-URG-OPEN');
  await verifyOpeningEvidence(surgeon, `/surgeon/cases/${w2Id}`, w2Id, openingId, 'clinical', 'theatre', 'CLIN-W2-OPEN');
  await closePage(surgeon);

  const anaesthetist = await signIn('anaesthetist', 1280);
  await verifyOpeningEvidence(anaesthetist, `/anaesthetist/cases/${wUrgId}`, wUrgId, openingId, 'anaesthesia', 'theatre', 'ANAES-URG-OPEN');
  await verifyOpeningEvidence(anaesthetist, `/anaesthetist/cases/${w2Id}`, w2Id, openingId, 'anaesthesia', 'theatre', 'ANAES-W2-OPEN');
  await closePage(anaesthetist);

  // Actual pharmacy account (Joseph T.) verifies resources for both candidates on the opening AND checks no crash when done tasks exist!
  const pharmacy = await signIn('pharmacy', 1280);
  await verifyOpeningEvidence(pharmacy, '/pharmacy', wUrgId, openingId, 'resources', 'theatre', 'IOL-URG-OPEN');
  await verifyOpeningEvidence(pharmacy, '/pharmacy', w2Id, openingId, 'resources', 'theatre', 'IOL-W2-OPEN');
  await pharmacy.goto(origin + '/pharmacy/schedule');
  await pharmacy.getByRole('heading', { name: 'Lens schedule' }).waitFor();
  await closePage(pharmacy);

  // 7. FR-07 & FR-08: Priority departure request + approval, declined offer, and accepted offer
  await clerkOffer.reload();

  // Request priority departure for W2 ahead of W-URG
  await w2Row.getByRole('button', { name: 'Ask to offer out of order' }).click();
  await clerkOffer.getByLabel('Reason').fill('Higher priority patient cannot travel until Wednesday morning.');
  await clerkOffer.getByRole('button', { name: 'Request priority review' }).click();
  await clerkOffer.getByText('Priority review pending', { exact: true }).waitFor();

  // Manager approves departure
  const mgrReview = await signIn('manager', 1280);
  await mgrReview.goto(origin + '/manager/reviews');
  await mgrReview.getByText('W2 · routine', { exact: false }).waitFor();
  await mgrReview.getByLabel('Review note').fill('Confirmed with surgeon');
  await mgrReview.getByRole('button', { name: 'Approve', exact: true }).click();
  await mgrReview.getByText('Nothing awaiting review', { exact: true }).waitFor();
  await closePage(mgrReview);

  // Clerk offers to W2, records Declined, then offers to W-URG, records Accepted
  await clerkOffer.reload();
  await w2Row.getByRole('button', { name: 'Offer', exact: true }).click();
  await clerkOffer.getByRole('button', { name: 'Make provisional offer' }).click();
  await clerkOffer.getByRole('button', { name: 'Record response' }).click();
  await clerkOffer.locator('dialog select[name="decision"]').selectOption('declined');
  await clerkOffer.getByLabel('Verified respondent reference').fill('RESP-W2-DEC');
  await clerkOffer.getByLabel('Recipient authority reference').fill('AUTH-W2-DEC');
  await clerkOffer.getByRole('button', { name: 'Record response' }).last().click();
  await clerkOffer.getByText('Offer declined. The patient keeps their existing place.', { exact: true }).waitFor();

  await urgRow.getByRole('button', { name: 'Offer', exact: true }).click();
  await clerkOffer.getByRole('button', { name: 'Make provisional offer' }).click();
  await clerkOffer.getByRole('button', { name: 'Record response' }).click();
  await clerkOffer.locator('dialog select[name="decision"]').selectOption('accepted');
  await clerkOffer.getByLabel('Verified respondent reference').fill('RESP-URG-ACC');
  await clerkOffer.getByLabel('Recipient authority reference').fill('AUTH-URG-ACC');
  await clerkOffer.getByRole('button', { name: 'Record response' }).last().click();
  await clerkOffer.getByText('Offer accepted. A booking move has been prepared for the hospital booker.', { exact: false }).waitFor();
  const openMove = clerkOffer.getByRole('link', { name: 'Open move' });
  await openMove.waitFor();
  const moveId = (await openMove.getAttribute('href')).split('/').at(-1);
  assert.ok(moveId, 'The accepted offer must link to a prepared move.');

  // Register booking identity B-URG for W-URG so we can publish the hospital's updated S11 list for readback
  await clerkOffer.goto(origin + '/clerk/lists/intake');
  await clerkOffer.getByRole('radio', { name: 'Booking identity' }).click();
  await clerkOffer.locator('main').getByLabel('Case').selectOption(wUrgId);
  await clerkOffer.getByLabel('Hospital episode reference').fill('C-URG-1');
  await clerkOffer.getByLabel('Booking reference').fill('B-URG');
  await clerkOffer.getByLabel('Source record reference').fill('INTAKE-BOOK-URG');
  const bookingReply = clerkOffer.waitForResponse((res) => res.url().endsWith(`/cases/${wUrgId}/booking-identities`) && res.request().method() === 'POST');
  await clerkOffer.getByRole('button', { name: 'Register booking identity' }).click();
  const registeredBooking = await bookingReply;
  assert.equal(registeredBooking.status(), 201, await registeredBooking.text());
  const { bookingId: movedBookingId } = await registeredBooking.json();
  assert.ok(movedBookingId, 'Expected the booking identity registered for W-URG.');
  await clerkOffer.getByText('Booking identity registered.', { exact: false }).waitFor();
  await clerkOffer.goto(origin + '/clerk');
  await clerkOffer.getByText('See the hospital booker for pending moves.', { exact: true }).waitFor();
  const queueTile = clerkOffer.locator('.stat').filter({ hasText: 'Booking queue' });
  assert.equal(await queueTile.locator('.stat-value').textContent(), '—');
  await clerkOffer.getByRole('link', { name: 'Calls due 0', exact: true }).waitFor();
  await closePage(clerkOffer);

  // 8. FR-09: Booker submits preflight checks, requests one-time instruction, publishes hospital readback list, confirms move
  assert.ok(Date.now() < destinationStarts, 'The disposable S11 session must still be in the future to issue booking instructions.');
  const booker = await signIn('booker', 1280);
  await booker.locator(`a[href="/booker/moves/${moveId}"]`).click();
  await booker.getByText('On the waiting list', { exact: true }).waitFor();
  await booker.getByText('S11 · vacant', { exact: true }).waitFor();
  await booker.getByLabel('Original arrangement reference').fill('ORIG-WAIT-CHECK');
  await booker.getByLabel('Destination vacancy reference').fill('DEST-VACANT-CHECK');
  await booker.getByRole('button', { name: 'Record hospital checks' }).click();
  await booker.getByRole('button', { name: 'Request booking instruction' }).click();
  await booker.getByText('Use by', { exact: true }).waitFor();

  // Clerk publishes revision 11 showing W-URG booked in S11 (with C731-REPL cancelled)
  const clerkPub = await signIn('clerk', 1280);
  const confirmedDir = await writeRosterBundle('revision-11-confirmed', 11, [
    [w1RowCols[0], 'C731-REPL', w1RowCols[2], w1RowCols[3], w1RowCols[4], 'DR4', w1RowCols[6], w1RowCols[7], 'CATARACT', 'left', 'cancelled'],
    ['B-URG', 'C-URG-1', 'H1', 'P-URG-1', w1RowCols[4], 'DR4', w1RowCols[6], w1RowCols[7], 'CATARACT', 'left', 'booked'],
  ], baseManifest, new Date());
  await clerkPub.goto(origin + '/clerk/lists/import');
  await clerkPub.getByLabel('Manifest (JSON)').setInputFiles(confirmedDir + '/manifest.json');
  await clerkPub.getByLabel('Roster (CSV)').setInputFiles(confirmedDir + '/roster.csv');
  await clerkPub.getByRole('button', { name: 'Upload list' }).click();
  await clerkPub.getByText('Revision 11 · published', { exact: false }).waitFor();
  await closePage(clerkPub);

  // Booker reconciles move as Confirmed using the published destination observation
  await booker.reload();
  await booker.getByLabel('Move outcome').selectOption('confirmed');
  await booker.locator('select[name="origin-disposition"]').selectOption('placed');
  await booker.locator('input[name="origin-reference"]').fill('RB-ORIG-PLACED');
  await booker.locator('select[name="destination-disposition"]').selectOption('booked');
  const destObsSel = booker.locator('select[name="destination-observation"]');
  const destObsVal = await destObsSel.locator('option', { hasText: /^S11 · .* · booked$/ }).getAttribute('value');
  assert.ok(destObsVal, 'Expected published booking observation for W-URG');
  await destObsSel.selectOption(destObsVal);
  await booker.locator('input[name="destination-reference"]').fill('RB-DEST-BOOKED');
  await booker.getByLabel('Hospital finality reference').fill('HOSP-FINAL-1');
  await booker.getByRole('button', { name: 'Record hospital result' }).click();
  await booker.getByText('The hospital booking has been confirmed.', { exact: true }).waitFor();
  await closePage(booker);

  // 9. FR-10: Clerk sees confirmed move on /clerk/moves and authorises + records patient contact on /clerk/calls
  assert.ok(Date.now() < destinationStarts, 'The disposable S11 session must still be in the future to authorise patient contact.');
  const clerkCalls = await signIn('clerk', 1280);
  await clerkCalls.goto(origin + '/clerk/moves');
  await clerkCalls.getByText('W-URG', { exact: true }).waitFor();
  await clerkCalls.goto(origin + '/clerk/calls');
  await clerkCalls.getByRole('heading', { name: 'W-URG' }).waitFor();
  await clerkCalls.getByText('Channel to verify', { exact: true }).waitFor();
  // Negative check: mismatched proof must be refused before issuing the one-time contact instruction
  await clerkCalls.getByLabel('Verified recipient reference').fill('WRONG-RECIP');
  await clerkCalls.getByLabel('Recipient authority reference').fill('WRONG-AUTH');
  await clerkCalls.getByLabel('Verified contact channel reference').fill('WRONG-CHAN');
  const contactRefusal = clerkCalls.waitForResponse((res) => res.url().endsWith('/patient-contact') && res.request().method() === 'POST');
  await clerkCalls.getByRole('button', { name: 'Authorise contact' }).click();
  const refused = await contactRefusal;
  assert.equal(refused.status(), 422, await refused.text());
  assert.equal((await refused.json()).code, 'contact_proof_does_not_match');
  assert.equal(await clerkCalls.getByText('Authorised channel', { exact: true }).count(), 0);
  // Valid proof matching W-URG's reserve permission
  await clerkCalls.getByLabel('Verified recipient reference').fill('WITNESS-URG');
  await clerkCalls.getByLabel('Recipient authority reference').fill('AUTHORITY-URG');
  await clerkCalls.getByLabel('Verified contact channel reference').fill('PHONE-URG');
  await clerkCalls.getByRole('button', { name: 'Authorise contact' }).click();
  await clerkCalls.getByText('Authorised channel', { exact: true }).waitFor();
  await clerkCalls.getByText('PHONE-URG', { exact: true }).waitFor();
  await clerkCalls.getByLabel('Contact outcome').selectOption('delivered');
  await clerkCalls.getByLabel('Hospital contact result reference').fill('CALL-DELIVERED-1');
  const outcomeReply = clerkCalls.waitForResponse((res) => res.url().endsWith('/outcomes') && res.request().method() === 'POST');
  await clerkCalls.getByRole('button', { name: 'Record contact outcome' }).click();
  const recordedOutcome = await outcomeReply;
  assert.ok(recordedOutcome.ok(), await recordedOutcome.text());
  await clerkCalls.getByText('No confirmed moves awaiting patient contact', { exact: true }).waitFor();
  await clerkCalls.goto(origin + `/clerk/calls?c=${moveId}`);
  await clerkCalls.getByText('Recorded outcome · Delivered', { exact: true }).waitFor();
  assert.equal(await clerkCalls.getByText('Authorised channel', { exact: true }).count(), 0);
  await closePage(clerkCalls);

  // 10. FR-11: Register outcome + correction (supervisor), Finance collection + reversal + settlement + query + origin/destination slot dispositions (finance)
  const supervisor = await signIn('supervisor', 1280);
  for (const pathname of ['/surgeon', '/anaesthetist', '/pharmacy', '/pharmacy/schedule']) {
    await supervisor.goto(origin + pathname);
    await supervisor.locator('main h1').waitFor();
    assert.equal(new URL(supervisor.url()).pathname, pathname);
  }
  await supervisor.goto(origin + '/manager/register');
  await supervisor.locator('main select').first().selectOption(w1Id);
  await supervisor.getByLabel('Register operation reference').fill('OP-E2E-1');
  const happenedTime = localInput(new Date(Date.now() - 90 * 60_000));
  await supervisor.getByLabel('Happened at').fill(happenedTime);
  const pastOpt = supervisor.locator('select[name="sessionId"] option', { hasText: 'S-PAST-E2E' }).first();
  await pastOpt.waitFor({ state: 'attached' });
  const pastSessionVal = await pastOpt.getAttribute('value');
  assert.ok(pastSessionVal, 'Expected S-PAST-E2E in register sessions');
  await supervisor.locator('select[name="sessionId"]').selectOption(pastSessionVal);
  await supervisor.getByLabel('Register record reference').fill('REG-WIT-1');
  await supervisor.getByRole('button', { name: 'Record outcome' }).click();
  await supervisor.getByText('Outcome recorded for W1.', { exact: true }).waitFor();

  // FR-11: Register correction (revision 2)
  await supervisor.getByRole('button', { name: 'Revise', exact: true }).click();
  await supervisor.getByLabel('Register correction reference').fill('REG-CORR-WIT-1');
  await supervisor.getByRole('button', { name: 'Save register correction' }).click();
  await supervisor.getByText('Register correction saved for OP-E2E-1.', { exact: true }).waitFor();

  // FR-13: Restricted case export (prepare, read, revoke, verify 410 on re-read) + Recovery gate
  await supervisor.goto(origin + `/manager/cases/${w1Id}`);
  const exportRead = (res) => /\/exports\/[^/]+$/.test(new URL(res.url()).pathname) && res.request().method() === 'GET';
  await supervisor.getByLabel('Export purpose').fill('E2E audit export check');
  await supervisor.getByRole('button', { name: 'Prepare restricted export' }).click();
  const readExport = supervisor.waitForResponse(exportRead);
  await supervisor.getByRole('button', { name: 'Read export' }).click();
  const read = await readExport;
  assert.equal(read.status(), 200, await read.text());
  const exportContent = await read.json();
  assert.equal(exportContent.procedure, 'CATARACT');
  assert.equal(exportContent.side, 'left');
  await supervisor.getByLabel('Revocation reason').fill('E2E check completed');
  await supervisor.getByRole('button', { name: 'Revoke export' }).click();
  await supervisor.getByText('Revoked', { exact: true }).waitFor();
  const readRevoked = supervisor.waitForResponse(exportRead);
  await supervisor.getByRole('button', { name: 'Read export' }).click();
  const revoked = await readRevoked;
  assert.equal(revoked.url(), read.url());
  assert.equal(revoked.status(), 410, await revoked.text());
  assert.equal((await revoked.json()).code, 'export_unavailable');

  await supervisor.goto(origin + '/manager/recovery');
  await supervisor.getByRole('heading', { name: 'Recovery gate' }).waitFor();
  await supervisor.getByText('Effects open', { exact: true }).waitFor();

  // Actual finance user (Marike V.): Collection -> Reversal -> Second collection -> Settlement -> Query -> Former & Destination slots -> FR-12 Reporting!
  const finance = await signIn('finance', 1280);
  await finance.getByRole('row', { name: /OP-E2E-1\b.*\bW1\b/ }).getByRole('button', { name: 'Open', exact: true }).click();
  const todayStr = dateInput(new Date());
  await recordCollection(finance, 'COL-E2E-1', '1500.00', todayStr, 'LED-WIT-1');
  await settleCollection(finance, 'COL-E2E-1', todayStr, 'LED-WIT-SET-1');

  // Reverse COL-E2E-1
  await finance.locator('.row').filter({ hasText: 'COL-E2E-1' }).getByRole('button', { name: 'Reverse', exact: true }).click();
  await finance.getByLabel('Reversal posting reference').fill('COL-REV-1');
  await finance.getByLabel('Posting date').fill(todayStr);
  await finance.getByLabel('Ledger record reference').fill('LED-WIT-REV-1');
  await finance.getByRole('button', { name: 'Record reversal' }).click();
  await finance.getByText('COL-REV-1', { exact: true }).waitFor();
  await settleCollection(finance, 'COL-REV-1', todayStr, 'LED-WIT-SET-REV-1');

  await recordCollection(finance, 'COL-E2E-2', '1800.50', todayStr, 'LED-WIT-2');
  await settleCollection(finance, 'COL-E2E-2', todayStr, 'LED-WIT-SET-2');

  // Finance query raise & close
  await finance.getByRole('textbox', { name: 'Question' }).fill('Confirm remittance batch number');
  await finance.getByRole('button', { name: 'Raise query' }).click();
  await finance.getByText('Confirm remittance batch number', { exact: true }).waitFor();
  await finance.getByRole('textbox', { name: 'Answer' }).fill('Batch REM-88 confirmed');
  await finance.getByRole('button', { name: 'Close query' }).click();
  await finance.getByText('Answered', { exact: true }).waitFor();

  // Former & destination slot dispositions (W-URG moved from waiting list -> no origin slot; record + revise destination slot)
  await finance.goto(origin + '/finance/slots');
  await finance.getByText('Former slot: waiting list', { exact: true }).waitFor();
  await finance.getByRole('button', { name: 'Open', exact: true }).first().click();
  await finance.getByText('Former slot (origin): No staffed slot (waiting-list placement)', { exact: true }).waitFor();
  await finance.getByRole('button', { name: 'Record outcome' }).click();
  await finance.locator('dialog select').first().selectOption('idle');
  await finance.getByLabel('Hospital record reference').fill('SLOT-DEST-IDLE');
  await finance.getByRole('button', { name: 'Save outcome' }).click();
  await finance.getByText('New slot (destination): Unused', { exact: true }).waitFor();

  await finance.getByRole('button', { name: 'Revise outcome' }).click();
  await finance.locator('dialog select').first().selectOption('censored');
  await finance.getByLabel('Hospital record reference').fill('SLOT-DEST-CENS');
  await finance.getByRole('button', { name: 'Save outcome' }).click();
  await finance.getByText('New slot (destination): Not followed up (censored)', { exact: true }).waitFor();
  await finance.getByText('Revision 2', { exact: true }).waitFor();

  // 11. FR-12: Reporting cohort from /finance/reports (pre-registered cutoff in future -> auto-enables Prepare report!), rev 1 suppressed, rev 2 unsuppressed, rev 1 unchanged!
  await finance.goto(origin + '/finance/reports');
  await finance.getByRole('button', { name: 'Define a cohort' }).click();
  await finance.locator('label.row', { hasText: 'S-PAST-E2E' }).waitFor();
  await finance.getByLabel('Cohort key').fill('pilot-e2e');
  await finance.getByLabel('Approved definition reference').fill('DEF-E2E-1');
  await finance.getByLabel('Window starts').fill(dateInput(new Date(Date.now() - 86400_000)));
  await finance.getByLabel('Window ends (exclusive)').fill(dateInput(new Date(Date.now() + 2 * 86400_000)));
  for (const member of [/^S-PAST-E2E · /, /^S11 · /, 'W1', 'W-URG']) {
    await finance.locator('label.row', { has: finance.getByText(member, { exact: true }) }).getByRole('checkbox').check();
  }
  // The cohort includes the booked session and must commit before its cutoff.
  const cutoff = Math.ceil(Math.max(Date.parse(baseManifest.windowEnd), Date.now() + 20_000) / 1000) * 1000;
  await finance.getByLabel('Analysis cutoff').fill(localInput(cutoff, true));
  await finance.getByRole('button', { name: 'Save cohort' }).click();

  // Prepare report unlocks automatically once the pre-registered analysis cutoff passes
  const prepareReport = finance.getByRole('button', { name: 'Prepare report' });
  await finance.getByText('This cohort’s analysis cutoff has not passed.', { exact: true }).waitFor();
  assert.equal(await prepareReport.count(), 0, 'Preparing a report must be unavailable before the analysis cutoff.');
  await prepareReport.click({ timeout: cutoff - Date.now() + 15_000 });
  await finance.getByRole('heading', { name: 'Report revision 1' }).waitFor();
  const completedMetric = finance.getByRole('row', { name: /^Completed operations per staffed session\b/i });
  const settledMetric = finance.getByRole('row', { name: /^Settled facility collections\b/i });
  const waitMetric = finance.getByRole('row', { name: /^Wait in days per completed case\b/i });
  await completedMetric.getByText('Suppressed', { exact: true }).waitFor();
  await settledMetric.getByText('Suppressed', { exact: true }).waitFor();
  await waitMetric.getByText('Suppressed', { exact: true }).waitFor();

  await supervisor.goto(origin + '/manager/register');
  await supervisor.locator('main select').first().selectOption(wUrgId);
  await supervisor.getByLabel('Register operation reference').fill('OP-E2E-MOVED');
  await supervisor.getByLabel('Happened at').fill(localInput(destinationStarts));
  await supervisor.getByLabel('Move ID (optional)').fill(moveId);
  await supervisor.getByLabel('Register record reference').fill('REG-WIT-MOVED');
  const operationReply = supervisor.waitForResponse((res) => res.url().endsWith(`/cases/${wUrgId}/outcomes`) && res.request().method() === 'POST');
  await supervisor.getByRole('button', { name: 'Record outcome' }).click();
  const recordedOperation = await operationReply;
  assert.ok(recordedOperation.ok(), await recordedOperation.text());
  const { registerRevisionId } = await recordedOperation.json();
  await supervisor.getByText('Outcome recorded for W-URG.', { exact: true }).waitFor();
  const outcomes = await supervisor.request.get(`${origin}/v1/facilities/F1/cases/${wUrgId}/outcomes`);
  assert.ok(outcomes.ok(), await outcomes.text());
  const registerEntry = (await outcomes.json()).register.find((entry) => entry.registerRevisionId === registerRevisionId);
  assert.equal(registerEntry?.bookingId, movedBookingId, 'The saved operation must link the confirmed destination booking.');
  assert.equal(registerEntry.moveId, moveId, 'The saved operation must link the confirmed move.');
  assert.equal(registerEntry.disposition, 'completed');
  await closePage(supervisor);

  await finance.goto(origin + '/finance');
  await finance.getByRole('row', { name: /OP-E2E-MOVED\b.*\bW-URG\b/ }).getByRole('button', { name: 'Open', exact: true }).click();
  const settlementDate = dateInput(new Date());
  await recordCollection(finance, 'COL-E2E-MOVED', '500.75', settlementDate, 'LED-WIT-MOVED');
  await settleCollection(finance, 'COL-E2E-MOVED', settlementDate, 'LED-WIT-SET-MOVED');

  await finance.goto(origin + '/finance/slots');
  await finance.locator('.row', { has: finance.getByText('W-URG', { exact: true }) }).getByRole('button', { name: 'Open', exact: true }).click();
  await finance.getByRole('button', { name: 'Revise outcome' }).click();
  const slotDialog = finance.getByRole('dialog');
  await slotDialog.locator('select').first().selectOption('completed');
  await slotDialog.locator('select[name="register"]').selectOption(registerRevisionId);
  await slotDialog.getByLabel('Hospital record reference').fill('SLOT-DEST-COMPLETED');
  await slotDialog.getByRole('button', { name: 'Save outcome' }).click();
  await finance.getByText('New slot (destination): Completed', { exact: true }).waitFor();

  await finance.goto(origin + '/finance/reports');
  const finalReportReply = finance.waitForResponse((res) => {
    const url = new URL(res.url());
    return url.pathname.endsWith('/reports/sessions') && url.searchParams.get('revision') === '2' && res.request().method() === 'GET';
  });
  await finance.getByRole('button', { name: 'Prepare new revision' }).click();
  const finalReportResponse = await finalReportReply;
  assert.ok(finalReportResponse.ok(), await finalReportResponse.text());
  const finalReport = await finalReportResponse.json();
  const operationCount = finalReport.measures.find(({ metric }) => metric === 'completed_operations_per_staffed_session');
  assert.equal(operationCount.numerator, '2');
  assert.equal(operationCount.denominator, '2');
  const waitDays = finalReport.measures.find(({ metric }) => metric === 'completed_patient_wait_days');
  assert.equal(waitDays.suppressed, false);
  assert.equal(waitDays.denominator, '2');
  await settledMetric.getByText('230,125', { exact: true }).waitFor(); // ZAR minor units for W1 and W-URG.
  await finance.getByRole('heading', { name: 'Report revision 2' }).waitFor();
  // The late register and ledger evidence cannot change the first revision.
  await finance.getByRole('combobox', { name: 'Report revision' }).selectOption('1');
  await finance.getByRole('heading', { name: 'Report revision 1' }).waitFor();
  await completedMetric.getByText('Suppressed', { exact: true }).waitFor();
  await settledMetric.getByText('Suppressed', { exact: true }).waitFor();
  await waitMetric.getByText('Suppressed', { exact: true }).waitFor();
  await closePage(finance);

  // 12. FR-13: Site administration (members, profile, role add/remove, invitation + real .eml check, audit log + pagination, admin case restriction)
  const admin = await signIn('admin', 1280);
  await admin.locator('tr', { hasText: 'Thandi M.' }).getByRole('button', { name: 'Manage' }).click();
  await admin.getByRole('button', { name: 'Save profile' }).click();
  await admin.getByText('Profile saved.', { exact: true }).waitFor();
  await admin.locator('dialog').getByRole('combobox', { name: 'Add a role' }).selectOption('report_reviewer');
  await admin.getByRole('button', { name: 'Add role' }).click();
  await admin.locator('dialog .row', { hasText: 'Report reviewer' }).waitFor();
  await admin.locator('dialog .row', { hasText: 'Report reviewer' }).getByRole('button', { name: 'Remove' }).click();
  await admin.locator('dialog .modal-foot').getByRole('button', { name: 'Close', exact: true }).click();

  const inviteeEmail = 'e2e-invite@rehearsal.casebaton.test';
  await admin.getByRole('button', { name: 'Invite member' }).click();
  await admin.locator('dialog').getByRole('textbox', { name: 'Name' }).fill('E2E Invitee');
  await admin.locator('dialog').getByRole('textbox', { name: 'Work email' }).fill(inviteeEmail);
  const existingMail = new Set(await readdir(mailDir));
  await admin.getByRole('button', { name: 'Send invitation' }).click();
  await admin.getByText(`Invitation sent to ${inviteeEmail}.`, { exact: true }).waitFor();
  await admin.getByRole('button', { name: 'Done', exact: true }).click();

  await deliveredInvitation(inviteeEmail, existingMail);
  const invitation = admin.locator('.row', { hasText: inviteeEmail });
  await invitation.getByRole('button', { name: 'Withdraw', exact: true }).click();
  await invitation.waitFor({ state: 'detached' });

  await admin.goto(origin + '/admin/audit');
  await admin.getByRole('heading', { name: 'Audit log' }).waitFor();
  await admin.locator('tbody tr').first().waitFor();
  const loadOlder = admin.getByRole('button', { name: 'Load older entries' });
  if (await loadOlder.isVisible()) {
    const beforeCount = await admin.locator('tbody tr').count();
    await loadOlder.click();
    await admin.waitForFunction((n) => document.querySelectorAll('tbody tr').length > n, beforeCount);
  }
  await admin.goto(origin + `/admin/cases/${w1Id}`);
  await admin.getByText('Administration manages membership and grants.', { exact: false }).waitFor();
  await closePage(admin);

  const bookerIntake = await signIn('booker', 390);
  await bookerIntake.goto(origin + '/booker/lists/intake');
  await registerCaseAndCheckReceipt(bookerIntake, '/booker', 'BOOKER');
  await closePage(bookerIntake);

  console.log('PASS end-to-end browser verification covering FR-01 through FR-13 across all 10 roles');
} catch (error) {
  if (process.env.STAFF_SCREENSHOTS) {
    const lastContext = browser.contexts().at(-1);
    const page = lastContext?.pages().at(-1);
    try {
      if (page) {
        const output = process.env.STAFF_SCREENSHOTS;
        await page.screenshot({ path: output + '/workspace-failure.png', timeout: 5_000 });
        await writeFile(output + '/workspace-failure.txt',
          new URL(page.url()).pathname + '\n' + await page.locator('main').innerText({ timeout: 1_000 }));
      }
    } catch (failure) {
      console.error('Could not capture the failed workspace:', failure.message);
    }
  }
  throw error;
} finally {
  await browser.close();
}

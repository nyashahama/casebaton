import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { chromium } from '../../staffweb/node_modules/playwright-core/index.mjs';

const origin = process.env.STAFF_URL;
const files = process.env.STAFF_FILES;
const mailDir = process.env.STAFF_MAIL;
const accounts = JSON.parse(await readFile(files + '/accounts.json'));
const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN });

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
  const context = await browser.newContext({ viewport: { width, height: 900 } });
  const page = await context.newPage();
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

async function closePage(page) {
  assert.deepEqual(page._pageErrors, [], `Unhandled page errors: ${page._pageErrors.join('; ')}`);
  await page.context().close();
}

function localInput(date) {
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

function localInputSeconds(date) {
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 19);
}

function dateInput(date) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Johannesburg', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(date);
  const get = (k) => parts.find((p) => p.type === k).value;
  return `${get('year')}-${get('month')}-${get('day')}`;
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

async function verifyOpeningEvidence(page, url, caseId, openingLabel, kind, issuer, ref) {
  await page.goto(origin + url);
  if (url === '/pharmacy') {
    const caseSelect = page.locator('main select').first();
    await caseSelect.locator(`option[value="${caseId}"]`).waitFor({ state: 'attached' });
    await caseSelect.selectOption(caseId);
  }
  const kindSelect = page.getByLabel('Verification kind');
  if (await kindSelect.count()) {
    await kindSelect.selectOption(kind);
  }
  const targetSelect = page.getByLabel('Target');
  await targetSelect.locator('option[value^="opening:"]').first().waitFor({ state: 'attached' });
  const optionVal = await targetSelect.locator('option[value^="opening:"]').first().getAttribute('value');
  assert.ok(optionVal, `Expected staffed opening option for ${url} (${openingLabel})`);
  await targetSelect.selectOption(optionVal);
  await page.getByLabel('Source issuer').fill(issuer);
  await page.getByLabel('Source record reference').fill(ref);
  await page.getByLabel('Observed at').fill(new Date(Date.now() - 60_000).toISOString());
  await page.getByText('I checked that the source record applies to these booking details.', { exact: true }).click();
  const reply = page.waitForResponse((res) => res.url().endsWith('/evidence') && res.request().method() === 'POST');
  await page.getByRole('button', { name: 'Save evidence' }).click();
  const res = await reply;
  assert.equal(res.status(), 200, `Evidence save failed (${kind} on ${caseId}): ${await res.text()}`);
  await page.getByText('Evidence saved.', { exact: true }).waitFor();
}

try {
  // 1. Responsive layout, sessionStorage safety, access boundary, reserve permission & FR-01 list publish
  let w1Id = '';
  let w2Id = '';
  let wUrgId = '';
  const baseManifest = JSON.parse(await readFile(files + '/revision-7/manifest.json', 'utf8'));
  const baseCsvLines = (await readFile(files + '/revision-7/roster.csv', 'utf8')).trim().split('\n');
  const w1RowCols = baseCsvLines[1].split(','); // [B440,C731,H1,P4,R1,DR4,start,end,CATARACT,left,booked]

  for (const width of [1280, 390]) {
    const page = await signIn('clerk', width);
    const response = await page.request.get(origin + '/v1/facilities/F1/workspace');
    assert.equal(response.status(), 200);
    assert.equal(response.headers()['cache-control'], 'no-store');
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
      await page.getByLabel('Patient number issuer').fill('H1');
      await page.getByLabel('Patient number', { exact: true }).fill('P-URG-1');
      await page.getByLabel('Hospital episode reference').fill('C-URG-1');
      await page.getByLabel('Side').selectOption('left');
      await page.getByLabel('Funding plan reference').fill('A');
      await page.getByLabel('Clinical priority').selectOption('urgent');
      await page.getByLabel('On the waiting list since').fill(localInput(new Date(Date.now() - 10 * 86400_000)));
      await page.getByLabel('Waiting-list reference').fill('W-URG');
      await page.getByLabel('Source record reference').fill('INTAKE-CASE-URG');
      const caseReply = page.waitForResponse((res) => res.url().endsWith('/cases') && res.request().method() === 'POST');
      await page.getByRole('button', { name: 'Register patient and case' }).click();
      wUrgId = (await (await caseReply).json()).caseId;
      await page.getByText('Case registered.', { exact: false }).waitFor();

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
      await page.getByText('W1', { exact: true }).waitFor();
    }
    await closePage(page);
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
  assert.ok(caseData.evidence.some((ev) => ev.sourceRef === 'WORKSPACE-APP-1'));
  await closePage(liaisonMobile);

  // 3. FR-01 invalid row rejection + missing-booking detection (rev 9) + explicit release publication (rev 10 cancelling W1 on S11)
  const clerk = await signIn('clerk', 1280);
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
  await new Promise((r) => setTimeout(r, 100));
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
  await closePage(bookerEx);

  // 5. FR-04 & FR-05: Duty, handover, released booking follow-up, staffed opening approval, withdrawal & re-approval
  const manager = await signIn('manager', 1280);
  await manager.goto(origin + '/manager/duty');
  await manager.getByRole('button', { name: 'Assign' }).first().click();
  await manager.getByRole('button', { name: 'Save', exact: true }).click();
  await manager.locator('textarea.handover').fill('E2E shift handover: Theatre 1 slot released.');
  await manager.getByRole('button', { name: 'Save handover note' }).click();
  await manager.getByText('Saved by Nomsa B.', { exact: false }).waitFor();

  await manager.goto(origin + '/manager/releases');
  await manager.getByText('W1', { exact: true }).waitFor();
  await manager.getByText('Follow-up recorded', { exact: true }).waitFor();

  // Approve opening #1, then withdraw it (FR-05), then approve replacement opening #2
  await manager.getByRole('button', { name: 'Approve staffed time' }).first().click();
  await manager.getByLabel('Staffing and resource check reference').fill('STAFF-CHECK-1');
  await manager.getByRole('button', { name: 'Approve opening' }).click();
  await manager.getByText('Staffed opening approved.', { exact: true }).waitFor();

  await manager.getByRole('button', { name: 'Withdraw', exact: true }).first().click();
  await manager.getByLabel('Withdrawal reason').fill('Temporary staffing check');
  await manager.getByRole('button', { name: 'Withdraw opening' }).click();
  await manager.getByText('Opening withdrawn.', { exact: true }).waitFor();

  await manager.getByRole('button', { name: 'Approve staffed time' }).first().click();
  await manager.getByLabel('Staffing and resource check reference').fill('STAFF-CHECK-2');
  await manager.getByRole('button', { name: 'Approve opening' }).click();
  await manager.getByText('Staffed opening approved.', { exact: true }).waitFor();
  await closePage(manager);

  // 6. FR-03 & FR-07: Opening-scoped readiness evidence recorded by EACH real specialist role (liaison, surgeon, anaesthetist, pharmacy!)
  const liaison = await signIn('liaison', 1280);
  await verifyOpeningEvidence(liaison, `/practice/cases/${wUrgId}`, wUrgId, 'S11', 'funding', 'SCHEME1', 'FUND-URG-OPEN');
  await verifyOpeningEvidence(liaison, `/practice/cases/${w2Id}`, w2Id, 'S11', 'funding', 'SCHEME1', 'FUND-W2-OPEN');
  await closePage(liaison);

  const surgeon = await signIn('surgeon', 1280);
  await verifyOpeningEvidence(surgeon, `/surgeon/cases/${wUrgId}`, wUrgId, 'S11', 'clinical', 'theatre', 'CLIN-URG-OPEN');
  await verifyOpeningEvidence(surgeon, `/surgeon/cases/${w2Id}`, w2Id, 'S11', 'clinical', 'theatre', 'CLIN-W2-OPEN');
  await closePage(surgeon);

  const anaesthetist = await signIn('anaesthetist', 1280);
  await verifyOpeningEvidence(anaesthetist, `/anaesthetist/cases/${wUrgId}`, wUrgId, 'S11', 'anaesthesia', 'theatre', 'ANAES-URG-OPEN');
  await verifyOpeningEvidence(anaesthetist, `/anaesthetist/cases/${w2Id}`, w2Id, 'S11', 'anaesthesia', 'theatre', 'ANAES-W2-OPEN');
  await closePage(anaesthetist);

  // Actual pharmacy account (Joseph T.) verifies resources for both candidates on the opening AND checks no crash when done tasks exist!
  const pharmacy = await signIn('pharmacy', 1280);
  await verifyOpeningEvidence(pharmacy, '/pharmacy', wUrgId, 'S11', 'resources', 'theatre', 'IOL-URG-OPEN');
  await verifyOpeningEvidence(pharmacy, '/pharmacy', w2Id, 'S11', 'resources', 'theatre', 'IOL-W2-OPEN');
  await pharmacy.goto(origin + '/pharmacy/schedule');
  await pharmacy.getByRole('heading', { name: 'Lens schedule' }).waitFor();
  await closePage(pharmacy);

  // 7. FR-07 & FR-08: Priority departure request + approval, declined offer, and accepted offer
  const clerkOffer = await signIn('clerk', 1280);
  await clerkOffer.goto(origin + '/clerk/openings');
  await clerkOffer.locator('a.ocard').first().click();
  await clerkOffer.getByText('W-URG', { exact: true }).waitFor();
  await clerkOffer.getByText('W2', { exact: true }).waitFor();

  // Request priority departure for W2 ahead of W-URG
  await clerkOffer.getByRole('button', { name: 'Ask to offer out of order' }).click();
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
  const w2Row = clerkOffer.locator('.row.cand', { hasText: 'W2' });
  await w2Row.getByRole('button', { name: 'Offer', exact: true }).click();
  await clerkOffer.getByRole('button', { name: 'Make provisional offer' }).click();
  await clerkOffer.getByRole('button', { name: 'Record response' }).click();
  await clerkOffer.locator('dialog select[name="decision"]').selectOption('declined');
  await clerkOffer.getByLabel('Verified respondent reference').fill('RESP-W2-DEC');
  await clerkOffer.getByLabel('Recipient authority reference').fill('AUTH-W2-DEC');
  await clerkOffer.getByRole('button', { name: 'Record response' }).last().click();
  await clerkOffer.getByText('Offer declined. The patient keeps their existing place.', { exact: true }).waitFor();

  const urgRow = clerkOffer.locator('.row.cand', { hasText: 'W-URG' });
  await urgRow.getByRole('button', { name: 'Offer', exact: true }).click();
  await clerkOffer.getByRole('button', { name: 'Make provisional offer' }).click();
  await clerkOffer.getByRole('button', { name: 'Record response' }).click();
  await clerkOffer.locator('dialog select[name="decision"]').selectOption('accepted');
  await clerkOffer.getByLabel('Verified respondent reference').fill('RESP-URG-ACC');
  await clerkOffer.getByLabel('Recipient authority reference').fill('AUTH-URG-ACC');
  await clerkOffer.getByRole('button', { name: 'Record response' }).last().click();
  await clerkOffer.getByText('Offer accepted. A booking move has been prepared for the hospital booker.', { exact: false }).waitFor();
  await clerkOffer.getByRole('link', { name: 'Open move' }).waitFor();

  // Register booking identity B-URG for W-URG so we can publish the hospital's updated S11 list for readback
  await clerkOffer.goto(origin + '/clerk/lists/intake');
  await clerkOffer.getByRole('radio', { name: 'Booking identity' }).click();
  await clerkOffer.locator('main').getByLabel('Case').selectOption(wUrgId);
  await clerkOffer.getByLabel('Hospital episode reference').fill('C-URG-1');
  await clerkOffer.getByLabel('Booking reference').fill('B-URG');
  await clerkOffer.getByLabel('Source record reference').fill('INTAKE-BOOK-URG');
  await clerkOffer.getByRole('button', { name: 'Register booking identity' }).click();
  await clerkOffer.getByText('Booking identity registered.', { exact: false }).waitFor();
  await closePage(clerkOffer);

  // 8. FR-09: Booker submits preflight checks, requests one-time instruction, publishes hospital readback list, confirms move
  const booker = await signIn('booker', 1280);
  await booker.locator('a.row.row-btn', { hasText: 'W-URG' }).click();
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
  ], baseManifest, new Date(Date.now() - 1_000));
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
  const destObsVal = await destObsSel.locator('option').evaluateAll((opts) => {
    const m = opts.find((o) => o.value);
    return m ? m.value : '';
  });
  assert.ok(destObsVal, 'Expected published booking observation for W-URG');
  await destObsSel.selectOption(destObsVal);
  await booker.locator('input[name="destination-reference"]').fill('RB-DEST-BOOKED');
  await booker.getByLabel('Hospital finality reference').fill('HOSP-FINAL-1');
  await booker.getByRole('button', { name: 'Record hospital result' }).click();
  await booker.getByText('The hospital booking has been confirmed.', { exact: true }).waitFor();
  await closePage(booker);

  // 9. FR-10: Clerk sees confirmed move on /clerk/moves and authorises + records patient contact on /clerk/calls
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
  await clerkCalls.getByRole('button', { name: 'Authorise contact' }).click();
  await clerkCalls.getByText('does not match the recorded reserve permission', { exact: false }).waitFor();
  // Valid proof matching W-URG's reserve permission
  await clerkCalls.getByLabel('Verified recipient reference').fill('WITNESS-URG');
  await clerkCalls.getByLabel('Recipient authority reference').fill('AUTHORITY-URG');
  await clerkCalls.getByLabel('Verified contact channel reference').fill('PHONE-URG');
  await clerkCalls.getByRole('button', { name: 'Authorise contact' }).click();
  await clerkCalls.getByText('Authorised channel', { exact: true }).waitFor();
  await clerkCalls.getByText('PHONE-URG', { exact: true }).waitFor();
  await clerkCalls.getByLabel('Contact outcome').selectOption('delivered');
  await clerkCalls.getByLabel('Hospital contact result reference').fill('CALL-DELIVERED-1');
  await clerkCalls.getByRole('button', { name: 'Record contact outcome' }).click();
  await clerkCalls.getByText('Recorded outcome · delivered', { exact: true }).waitFor();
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
  await supervisor.getByLabel('Export purpose').fill('E2E audit export check');
  await supervisor.getByRole('button', { name: 'Prepare restricted export' }).click();
  await supervisor.getByRole('button', { name: 'Read export' }).click();
  await supervisor.getByText('CATARACT · left', { exact: false }).first().waitFor();
  await supervisor.getByLabel('Revocation reason').fill('E2E check completed');
  await supervisor.getByRole('button', { name: 'Revoke export' }).click();
  await supervisor.getByText('Revoked', { exact: true }).waitFor();
  await supervisor.getByRole('button', { name: 'Read export' }).click();
  await supervisor.getByText('This export has expired, been revoked, or is no longer permitted.', { exact: true }).waitFor();

  await supervisor.goto(origin + '/manager/recovery');
  await supervisor.getByRole('heading', { name: 'Recovery gate' }).waitFor();
  await supervisor.getByText('Effects open', { exact: true }).waitFor();

  // Actual finance user (Marike V.): Collection -> Reversal -> Second collection -> Settlement -> Query -> Former & Destination slots -> FR-12 Reporting!
  const finance = await signIn('finance', 1280);
  await finance.getByRole('button', { name: 'Open', exact: true }).first().click();
  const todayStr = dateInput(new Date());
  await finance.getByRole('button', { name: 'Record collection' }).click();
  await finance.getByLabel('Posting reference').fill('COL-E2E-1');
  await finance.getByLabel('Amount (ZAR)').fill('1500.00');
  await finance.getByLabel('Posting date').fill(todayStr);
  await finance.getByLabel('Ledger record reference').fill('LED-WIT-1');
  await finance.getByRole('button', { name: 'Record collection' }).last().click();
  await finance.getByText('COL-E2E-1', { exact: true }).waitFor();

  // Reverse COL-E2E-1
  await finance.getByRole('button', { name: 'Reverse', exact: true }).first().click();
  await finance.getByLabel('Reversal posting reference').fill('COL-REV-1');
  await finance.getByLabel('Posting date').fill(todayStr);
  await finance.getByLabel('Ledger record reference').fill('LED-WIT-REV-1');
  await finance.getByRole('button', { name: 'Record reversal' }).click();
  await finance.getByText('COL-REV-1', { exact: true }).waitFor();

  // Record second collection COL-E2E-2 and settle it
  await finance.getByRole('button', { name: 'Record collection' }).click();
  await finance.getByLabel('Posting reference').fill('COL-E2E-2');
  await finance.getByLabel('Amount (ZAR)').fill('1800.50');
  await finance.getByLabel('Posting date').fill(todayStr);
  await finance.getByLabel('Ledger record reference').fill('LED-WIT-2');
  await finance.getByRole('button', { name: 'Record collection' }).last().click();
  await finance.getByText('COL-E2E-2', { exact: true }).waitFor();

  await finance.getByRole('button', { name: 'Record settlement' }).first().click();
  await finance.getByLabel('Settlement date').fill(todayStr);
  await finance.getByLabel('Ledger record reference').fill('LED-WIT-SET-2');
  await finance.getByRole('button', { name: 'Record settlement' }).last().click();
  await finance.getByText(`Settled on ${todayStr}`, { exact: true }).waitFor();

  // Finance query raise & close
  await finance.getByRole('textbox', { name: 'Question' }).fill('Confirm remittance batch number');
  await finance.getByRole('button', { name: 'Raise query' }).click();
  await finance.getByText('Confirm remittance batch number', { exact: true }).waitFor();
  await finance.getByRole('textbox', { name: 'Answer' }).fill('Batch REM-88 confirmed');
  await finance.getByRole('button', { name: 'Close query' }).click();
  await finance.getByText('Answered', { exact: true }).waitFor();

  // Former & destination slot dispositions (W-URG moved from waiting list -> no origin slot; record + revise destination slot)
  await finance.goto(origin + '/finance/slots');
  await finance.getByText('Origin: Waiting list', { exact: true }).waitFor();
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
  await finance.getByText('New slot (destination): Censored', { exact: true }).waitFor();
  await finance.getByText('Revision 2', { exact: true }).waitFor();

  // 11. FR-12: Reporting cohort from /finance/reports (pre-registered cutoff in future -> auto-enables Prepare report!), rev 1 suppressed, rev 2 unsuppressed, rev 1 unchanged!
  await finance.goto(origin + '/finance/reports');
  await finance.getByRole('button', { name: 'Define a cohort' }).click();
  await finance.locator('label.row', { hasText: 'S-PAST-E2E' }).waitFor();
  await finance.getByLabel('Cohort key').fill('pilot-e2e');
  await finance.getByLabel('Approved definition reference').fill('DEF-E2E-1');
  await finance.getByLabel('Window starts').fill(dateInput(new Date(Date.now() - 86400_000)));
  await finance.getByLabel('Window ends (exclusive)').fill(dateInput(new Date(Date.now() + 2 * 86400_000)));
  await finance.getByLabel('Analysis cutoff').fill(localInputSeconds(new Date(Date.now() + 3_000)));
  await finance.locator('label.row', { hasText: 'S-PAST-E2E' }).locator('input[type="checkbox"]').check();
  await finance.locator('label.row', { hasText: 'W1' }).locator('input[type="checkbox"]').check();
  await finance.locator('label.row', { hasText: 'W2' }).locator('input[type="checkbox"]').check();
  await finance.getByRole('button', { name: 'Save cohort' }).click();

  // Prepare report unlocks automatically once the pre-registered analysis cutoff passes
  await finance.getByRole('button', { name: 'Prepare report' }).waitFor({ timeout: 15_000 });
  await finance.getByRole('button', { name: 'Prepare report' }).click();
  await finance.getByRole('heading', { name: 'Report revision 1' }).waitFor();
  assert.ok(await finance.getByText('Suppressed', { exact: true }).count() > 0, 'Revision 1 should suppress cell < 2');

  // Record second completed operation (W2 in S-PAST-E2E) so revision 2 passes minimum cell size
  await supervisor.goto(origin + '/manager/register');
  await supervisor.locator('main select').first().selectOption(w2Id);
  await supervisor.getByLabel('Register operation reference').fill('OP-E2E-2');
  await supervisor.getByLabel('Happened at').fill(happenedTime);
  await supervisor.locator('select[name="sessionId"] option', { hasText: 'S-PAST-E2E' }).first().waitFor({ state: 'attached' });
  await supervisor.locator('select[name="sessionId"]').selectOption(pastSessionVal);
  await supervisor.getByLabel('Register record reference').fill('REG-WIT-2');
  await supervisor.getByRole('button', { name: 'Record outcome' }).click();
  await supervisor.getByText('Outcome recorded for W2.', { exact: true }).waitFor();
  await closePage(supervisor);

  await finance.getByRole('button', { name: 'Prepare new revision' }).click();
  await finance.getByRole('heading', { name: 'Report revision 2' }).waitFor();
  // With 2 completed operations (W1 + W2), completed_patient_wait_days meets min cell size 2 and is unsuppressed
  const waitRowRev2 = finance.locator('tr', { hasText: 'Wait in days per completed case' });
  await waitRowRev2.waitFor();
  assert.equal(await waitRowRev2.getByText('Suppressed', { exact: true }).count(), 0, 'Revision 2 must unsuppress wait days once count >= 2');
  // Verify revision 1 can still be viewed and stayed suppressed
  await finance.getByRole('combobox', { name: 'Report revision' }).selectOption('1');
  await finance.getByRole('heading', { name: 'Report revision 1' }).waitFor();
  assert.ok(await finance.locator('tr', { hasText: 'Wait in days per completed case' }).getByText('Suppressed', { exact: true }).count() > 0, 'Historical revision 1 must stay suppressed');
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

  await admin.getByRole('button', { name: 'Invite member' }).click();
  await admin.locator('dialog').getByRole('textbox', { name: 'Name' }).fill('E2E Invitee');
  await admin.locator('dialog').getByRole('textbox', { name: 'Work email' }).fill('e2e-invite@rehearsal.casebaton.test');
  await admin.getByRole('button', { name: 'Send invitation' }).click();
  await admin.getByText('Invitation sent to e2e-invite@rehearsal.casebaton.test.', { exact: true }).waitFor();
  await admin.getByRole('button', { name: 'Done', exact: true }).click();

  if (mailDir) {
    let emails = [];
    for (let i = 0; i < 20; i++) {
      emails = (await readdir(mailDir)).filter((f) => f.endsWith('.eml'));
      if (emails.length > 0) break;
      await new Promise((r) => setTimeout(r, 250));
    }
    assert.ok(emails.length > 0, 'Expected invitation .eml to be written to STAFF_MAIL');
  }
  await admin.getByRole('button', { name: 'Withdraw', exact: true }).first().click();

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

  console.log('PASS end-to-end browser verification covering FR-01 through FR-13 across all 10 roles');
} finally {
  await browser.close();
}

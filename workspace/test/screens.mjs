import assert from 'node:assert/strict';

export async function checkFrame(page) {
  await page.setViewportSize({ width: 1862, height: 930 });
  await page.goto('/clerk');
  const header = page.locator('.shift-head');
  await header.waitFor();
  const bounds = await header.boundingBox();
  const nav = await page.getByRole('complementary', { name: 'Workspace' }).boundingBox();
  const gutters = [bounds.x - nav.width, page.viewportSize().width - bounds.x - bounds.width];
  assert.ok(Math.abs(gutters[0] - gutters[1]) < 2, 'Balance the workspace between the sidebar and the window edge');
  assert.ok(gutters[1] < 100, 'Use the available width on large clinical workstations');
  const theme = page.getByRole('button', { name: 'Use light appearance' });
  await theme.click();
  await page.getByRole('button', { name: /Switch workspace/ }).click();
  await page.getByRole('menuitem', { name: 'Sign out' }).click();
  await page.getByRole('link', { name: /Theatre clerk/ }).waitFor();
  assert.equal(await page.locator('html').getAttribute('data-appearance'), 'light');
  await page.getByRole('button', { name: 'Use dark appearance' }).click();
  await page.getByRole('link', { name: /Theatre clerk/ }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  await theme.waitFor();
  assert.ok((await page.locator('.top').boundingBox()).height <= 102, 'Keep the phone header to two lines of controls');
  const search = page.getByRole('combobox', { name: 'Search cases' });
  await search.fill('CB-021');
  await page.getByRole('button', { name: 'Clear case search' }).click();
  assert.equal(await search.inputValue(), '');
  assert.ok(await search.evaluate(el => el === document.activeElement));
  assert.equal(await search.getAttribute('aria-expanded'), 'false');
  await page.setViewportSize({ width: 1280, height: 720 });
}

export async function checkWeeklyReports(page) {
  for (const width of [1440, 320]) {
    await page.setViewportSize({ width, height: 820 });
    await page.goto('/manager/reports');
    const figure = page.getByRole('figure', { name: 'Released minutes used again' });
    await figure.waitFor();
    assert.match(await figure.innerText(), /80%/);
    assert.match(await figure.innerText(), /180 of 225 released minutes/);
    assert.ok(await figure.locator('.bars-grid em').evaluateAll(labels => labels.every(el => {
      const range = document.createRange();
      range.selectNodeContents(el);
      return range.getClientRects().length === 1;
    })), 'Axis numbers should never wrap between digits');
    assert.deepEqual(await figure.locator('.bars-val').allTextContents(), ['45', '90', '0', '135', '180']);
    const table = figure.getByRole('table');
    await figure.getByRole('button', { name: 'View data' }).press('Enter');
    await table.getByRole('row', { name: /23 Feb.*0 of 45/ }).waitFor();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
    await figure.getByRole('button', { name: 'View chart' }).click();
    assert.ok(await figure.locator('.bars-plot').isVisible());
  }
  await page.setViewportSize({ width: 1280, height: 720 });
}

export async function checkSessionPicker(page) {
  await page.goto('/clerk?view=waiting');
  const overview = page.getByRole('region', { name: 'Session overview' });
  await overview.getByRole('radio', { name: /Thu 19 Mar/ }).click();
  await overview.getByRole('link', { name: /Recheck source/ }).waitFor();
  assert.equal(new URL(page.url()).searchParams.get('view'), 'waiting');
  assert.equal(new URL(page.url()).searchParams.get('list'), 'thu19');
  await page.reload();
  await overview.getByRole('radio', { name: /Thu 19 Mar/, checked: true }).press('ArrowRight');
  assert.equal(new URL(page.url()).searchParams.get('list'), 'fri20');
  await overview.getByRole('link', { name: /Held/ }).click();
  await page.getByRole('tabpanel').getByText('CB-021', { exact: true }).waitFor();
  const stale = page.getByRole('tab', { name: /Recheck source/ });
  assert.equal(await stale.count(), 1, 'Identify an out-of-date list before staff have to open it');
  assert.match(await stale.innerText(), /Thu 19 Mar/);
  await page.setViewportSize({ width: 320, height: 760 });
  await page.getByRole('tab', { name: /Mon 16 Mar/ }).click();
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    'Only the session strip should scroll horizontally');
  await stale.click();
  await page.getByRole('button', { name: 'Recheck source' }).click();
  assert.equal(await stale.count(), 0);
  await page.setViewportSize({ width: 1280, height: 720 });
}

export async function checkQueueSearch(page) {
  await page.goto('/clerk/worklist');
  const main = page.getByRole('main');
  const field = main.getByRole('searchbox', { name: 'Find a task' });
  await field.fill(' cb-031 ');
  assert.equal(await main.locator('.row-btn').count(), 1);
  assert.match(await main.locator('.ph').innerText(), /1 open task/);
  assert.equal(new URL(page.url()).search, '', 'Do not write typed case references to history');
  await main.getByRole('radio', { name: /Next hour/ }).click();
  await main.getByRole('button', { name: /CB-031/ }).click();
  await page.getByRole('dialog').waitFor();
  assert.ok(await field.isDisabled(), 'Filtering must not close a task behind an active review');
  await page.getByRole('dialog').getByRole('button', { name: 'Open case record' }).click();
  await main.getByRole('link', { name: 'Back to worklist' }).click();
  await page.getByRole('dialog').waitFor();
  assert.equal(await field.inputValue(), ' cb-031 ', 'Return to the same task search');
  assert.equal(await main.locator('.row-btn').count(), 1);
  await page.keyboard.press('Escape');
  await field.fill('no matching item');
  await main.getByText('Nothing matches these filters').waitFor();
  await main.getByRole('button', { name: 'Clear filters' }).click();
  assert.equal(await field.inputValue(), '');
  assert.equal(await main.locator('.row-btn').count(), 14);
}

export async function checkCaseDirectories(page) {
  for (const [path, back] of [['/clerk/reserve', 'Back to reserve list'], ['/practice/patients', 'Back to our patients'], ['/surgeon/patients', 'Back to my patients']]) {
    await page.goto(path);
    const main = page.getByRole('main');
    const field = main.getByRole('searchbox', { name: 'Filter cases' });
    await main.getByRole('radio', { name: /^Booked/ }).click();
    const category = page.url();
    await field.fill('cb-031');
    assert.equal(page.url(), category);
    assert.equal(await main.locator('tbody tr').count(), 1);
    await main.getByRole('link', { name: /CB-031/ }).click();
    await main.getByRole('link', { name: back }).waitFor();
    assert.match(await main.locator('.req').first().innerText(), /Funding/, 'Put outstanding checks before verified ones');
    await main.getByRole('link', { name: back }).click();
    await page.waitForURL(category);
    await main.getByRole('radio', { name: /^Booked/, checked: true }).waitFor();
    assert.equal(await field.inputValue(), 'cb-031', 'Keep the in-memory search when returning from a case');
    assert.equal(await main.locator('tbody tr').count(), 1);
    assert.ok(await main.getByRole('link', { name: /CB-031/ }).evaluate(el => el === document.activeElement),
      'Keyboard review resumes at the case that was opened');
    assert.ok(!await page.evaluate(() => JSON.stringify(history.state).toLowerCase().includes('cb-031')));
    await page.reload();
    assert.equal(await field.inputValue(), '', 'Free text should not survive a reload');
    await field.fill('CB-021');
    if (path === '/clerk/reserve') {
      await main.getByText('Move pending').waitFor();
    } else {
      await main.getByText('No matching cases').waitFor();
      assert.equal(await main.locator('tbody tr').count(), 0, 'Do not widen case access when filtering');
    }
    await main.getByRole('button', { name: 'Clear filters' }).click();
    assert.equal(new URL(page.url()).search, '');
    assert.equal(await field.inputValue(), '');
  }
}

export async function checkSearchLifetime(page) {
  await page.goto('/practice/patients');
  const main = page.getByRole('main');
  const field = main.getByRole('searchbox', { name: 'Filter cases' });
  await field.fill('cb-031');
  await page.getByRole('link', { name: 'Resolved' }).click();
  await page.getByRole('link', { name: 'Our patients' }).click();
  assert.equal(await field.inputValue(), '', 'Ordinary page navigation starts a fresh list');
  await field.fill('cb-031');
  await page.getByRole('button', { name: /Switch workspace/ }).click();
  await page.getByRole('menuitem', { name: /Surgeon/ }).click();
  await page.getByRole('link', { name: 'My patients' }).click();
  assert.equal(await field.inputValue(), '', 'Free text must not cross workspace boundaries');
  await field.fill('cb-031');
  await page.getByRole('button', { name: /Switch workspace/ }).click();
  await page.getByRole('menuitem', { name: 'Sign out' }).click();
  await page.getByRole('link', { name: /Surgeon/ }).click();
  await page.getByRole('link', { name: 'My patients' }).click();
  assert.equal(await field.inputValue(), '');
}

export async function checkMissingPages(page) {
  await page.setViewportSize({ width: 320, height: 720 });
  for (const [path, home, title] of [
    ['/manager/register', '/manager', 'Page unavailable'],
    ['/manager/recovery', '/manager', 'Page unavailable'],
    ['/clerk/reviews', '/clerk', 'Page unavailable'],
    ['/clerk/old-page', '/clerk', 'Page unavailable'],
    ['/clerk/moves/old-reference', '/clerk', 'Move unavailable'],
    ['/clerk/openings/old-reference', '/clerk', 'Opening unavailable'],
    ['/practice/tasks/old-reference', '/practice', 'Request unavailable'],
    ['/clerk/cases/old-reference', '/clerk', 'Case unavailable'],
    ['/finance/cases/CB-021', '/finance', 'You don’t have access to this record'],
  ]) {
    await page.goto(path);
    const main = page.getByRole('main');
    await main.waitFor();
    assert.equal(await main.getByRole('heading', { level: 1, name: title }).count(), 1, path);
    assert.doesNotMatch(await main.innerText(), /CB-021|old-reference/);
    await main.getByRole('link', { name: 'Back to workspace' }).click();
    await page.waitForURL(home);
    await main.getByRole('heading', { level: 1 }).waitFor();
  }
}

export async function checkHandoffs(page) {
  await page.goto('/clerk/moves');
  const main = page.getByRole('main');
  const first = main.getByRole('link').first();
  assert.match(await first.innerText(), /CB-021[\s\S]*Do not call to confirm/);
  await first.click();
  await main.getByRole('link', { name: 'Back to moves' }).click();
  await page.goto('/clerk/calls?c=C-1');
  const outcome = main.getByRole('radio', { name: 'No answer' });
  await outcome.press('ArrowRight');
  assert.ok(await main.getByRole('radio', { name: 'Wrong number' }).isChecked());
  await page.keyboard.press('Tab');
  assert.ok(await main.getByRole('button', { name: 'Record outcome' }).evaluate(el => el === document.activeElement));
}

export async function checkEvidence(page) {
  await page.goto('/practice/tasks/T-102');
  const aside = page.locator('main .split-side');
  await aside.getByText(/Funding · current evidence/).waitFor();
  const others = aside.getByRole('region', { name: 'Other readiness' });
  assert.doesNotMatch(await others.innerText(), /Funding|All verified/);
  assert.match(await others.innerText(), /\d+ other checks verified/);
}

export async function checkFundingRecord(page) {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/practice/tasks/T-102');
  const main = page.getByRole('main');
  const save = main.getByRole('button', { name: 'Save verification' });
  const scope = main.locator('label.check');
  await main.getByLabel('Approval reference').fill('AUTH-30444');
  await scope.first().click();
  await main.getByText('Authorised facility decision', { exact: true }).click();
  const ref = main.getByLabel('Decision reference');
  assert.equal(await ref.inputValue(), '', 'A scheme approval is not a facility decision');
  assert.ok(!await scope.first().getByRole('checkbox').isChecked(), 'The new record needs its own checks');
  const start = main.getByLabel('Covers from');
  const end = main.getByLabel('Covers to');
  assert.equal(await end.inputValue(), '', 'Only record dates the reviewer supplied');
  await ref.fill('FAC-7021');
  for (const checkbox of await scope.all()) await checkbox.click();
  await start.fill('2026-03-23');
  await end.fill('2026-03-21');
  assert.ok(await save.isDisabled());
  await main.getByText(/end date.*before.*start date/i).waitFor();
  await end.fill('2026-03-27');
  assert.ok(await save.isDisabled());
  await main.getByText(/include the booking on Mon 16 Mar/).waitFor();
  await start.fill('2026-03-16');
  await end.fill('2026-03-16');
  assert.ok(await save.isEnabled());
  await save.click();
  await page.reload();
  await main.getByText(/Verified FAC-7021/).first().waitFor();
  assert.doesNotMatch(await main.innerText(), /AUTH-30444/);
}

export async function checkAttestationChoice(page) {
  await page.goto('/anaesthetist/tasks/T-104');
  const main = page.getByRole('main');
  const accept = main.getByText('Fit for day-case anaesthesia on this date');
  const save = main.getByRole('button', { name: 'Save', exact: true });
  await accept.click();
  const plan = main.getByLabel('Anaesthetic plan');
  const ref = main.getByLabel('Clinical record reference');
  assert.equal(await plan.inputValue(), '', 'No clinical decision is made by the form');
  await ref.fill('AN-402');
  assert.ok(await save.isDisabled());
  await plan.selectOption({ index: 1 });
  assert.ok(await save.isEnabled());
  await main.getByText('I can’t attest yet', { exact: true }).click();
  assert.ok(await save.isDisabled());
  await main.getByLabel('What’s needed first').fill('Awaiting a review of the updated record.');
  await save.click();
  await page.reload();
  await main.getByText(/Cannot attest yet: Awaiting a review/).waitFor();
  assert.doesNotMatch(await main.innerText(), /AN-402/);
  await accept.click();
  assert.equal(await plan.inputValue(), '');
}

export async function checkPriorityChoice(page) {
  await page.goto('/surgeon/tasks/T-112');
  const main = page.getByRole('main');
  const save = main.getByRole('button', { name: 'Save priority' });
  await main.getByLabel('Clinical record reference').fill('CR-3691');
  assert.ok(await save.isDisabled(), 'Reviewing an existing priority requires an explicit choice');
  await main.getByText('Tier 2', { exact: true }).click();
  await save.click();
  await page.reload();
  await main.getByText(/Priority set to tier 2 · CR-3691/).first().waitFor();
}

export async function checkBookingReference(page) {
  await page.goto('/booker/moves/M-1');
  const open = page.getByRole('button', { name: 'Record the hospital booking change' });
  const modal = page.getByRole('dialog');
  const input = modal.getByLabel(/Hospital booking reference/);
  await open.click();
  assert.equal(await input.inputValue(), '');
  await input.fill('TEST-REF');
  await modal.getByRole('button', { name: 'Cancel' }).click();
  await open.click();
  assert.equal(await input.inputValue(), '', 'Discard a cancelled hospital reference');
  assert.ok(await modal.getByRole('button', { name: 'Record change' }).isDisabled());
  await page.keyboard.press('Escape');
}

export async function checkWrongNumber(page) {
  await page.goto('/clerk/calls?c=C-1');
  const main = page.getByRole('main');
  const phone = await main.locator('.call-checks .num').innerText();
  await main.getByRole('radio', { name: 'Wrong number' }).click();
  await main.getByRole('button', { name: 'Record outcome' }).click();
  await main.getByRole('region', { name: 'Attempts' }).getByText('Wrong number').waitFor();
  await page.reload();
  await main.getByRole('region', { name: 'Attempts' }).waitFor();
  assert.equal(await main.getByRole('button', { name: /Contact on hold.*Wrong number/ }).count(), 1,
    'The call list must show the hold even before the operator opens the call');
  assert.doesNotMatch(await main.innerText(), /No contact holds|Ready to call/);
  assert.equal(await main.locator('blockquote').count(), 0);
  assert.ok(!(await main.innerText()).includes(phone));
  for (const role of ['clerk', 'manager']) {
    await page.goto('/' + role);
    await main.getByRole('link', { name: /Contact on hold · CB-016.*Wrong number/ }).click();
    await main.getByText('Contact on hold', { exact: true }).waitFor();
    assert.ok(!(await main.innerText()).includes(phone));
  }
}

export async function checkImport(page) {
  await page.goto('/clerk/lists?session=tue');
  const main = page.getByRole('main');
  await main.getByRole('link', { name: 'Import a list' }).click();
  const session = main.getByRole('combobox', { name: 'Session' });
  assert.equal(await session.inputValue(), 'tue');
  await main.getByRole('radio', { name: /tue-17-mar.*csv/ }).check();
  await session.selectOption('wed');
  assert.ok(await main.getByRole('button', { name: 'Check rows' }).isDisabled());
  await session.selectOption('tue');
  await main.getByRole('radio', { name: /tue-17-mar.*xlsx/ }).check();
  await main.getByRole('button', { name: 'Check rows' }).click();
  await main.getByText(/theatre2-tue-17-mar.*xlsx/).waitFor();
  await main.getByRole('button', { name: 'Publish version 10' }).click();
  await main.getByRole('link', { name: 'Open the theatre lists' }).click();
  await main.getByRole('tab', { name: /Tue 17 Mar/, selected: true }).waitFor();
  assert.match(await main.innerText(), /v10|[Vv]ersion 10/);
}

export async function checkExceptions(page) {
  await page.goto('/clerk/exceptions');
  const main = page.getByRole('main');
  const reject = main.getByRole('button', { name: 'Reject row' }).last();
  await reject.click();
  const dialog = page.getByRole('dialog');
  assert.equal(await dialog.count(), 1, 'A rejected row cannot be restored here. Review it first.');
  assert.match(await dialog.innerText(), /row 9/i);
  await page.keyboard.press('Escape');
  assert.equal(await main.locator('.exc').count(), 2);
  await reject.click();
  await dialog.getByRole('button', { name: 'Reject row' }).click();
  await main.getByText(/Row 9 · rejected/).waitFor();
  await main.getByRole('button', { name: 'Match to CB-038' }).click();
  const reason = dialog.getByLabel(/How you confirmed it/);
  await reason.fill('   day   ');
  assert.ok(await dialog.getByRole('button', { name: 'Match row' }).isDisabled());
  const check = 'Source record checked with the booking team';
  await reason.fill(check);
  await dialog.getByRole('button', { name: 'Match row' }).click();
  await main.getByText(/Row 7 · matched/).waitFor();
  await page.reload();
  await main.getByRole('region', { name: 'Resolved today' }).getByText(check).waitFor();
  assert.doesNotMatch(await main.innerText(), /Every imported row/);
  await page.goto('/admin/audit');
  await main.getByText('Matched import row').waitFor();
  assert.ok(!(await main.innerText()).includes(check), 'Keep the confirmation note within the clerk view');
}

export async function checkRelease(page) {
  await page.goto('/manager/releases');
  const main = page.getByRole('main');
  const minutes = main.getByRole('spinbutton', { name: /Usable staffed minutes/ });
  const approve = main.getByRole('button', { name: 'Approve opening' });
  await minutes.waitFor();
  assert.ok(await approve.isDisabled());
  for (const item of await main.locator('.check').all()) {
    if (!(await item.getByRole('checkbox').isChecked())) await item.click();
  }
  assert.ok(await approve.isEnabled());
  for (const value of ['50', '44', '', '0']) {
    await minutes.fill(value);
    assert.ok(await approve.isDisabled(), 'Do not approve an invalid duration of ' + value);
    assert.equal(await minutes.getAttribute('aria-invalid'), 'true');
  }
  await minutes.fill('30');
  await approve.click();
  await main.getByText(/11:15 · 30 min/).waitFor();
}

export async function checkActivePage(page) {
  const current = page.locator('.side [aria-current="page"]');
  await page.goto('/practice/patients?status=booked');
  await page.getByRole('main').getByRole('link', { name: /CB-031/ }).click();
  assert.match(await current.innerText(), /Our patients/);
  await page.goto('/booker');
  await page.getByRole('main').getByRole('link', { name: /CB-021/ }).click();
  assert.match(await current.innerText(), /Booking queue/);
  await page.goto('/booker/history');
  const completed = page.getByRole('main').getByRole('link', { name: /CB-016/ });
  assert.doesNotMatch(await completed.innerText(), /Proposed/);
  await completed.click();
  assert.match(await current.innerText(), /Completed moves/);
  await page.getByRole('link', { name: /Back to completed moves/ }).click();
  await page.waitForURL('/booker/history');
}

export async function checkDutyOwner(page) {
  await page.goto('/manager/duty');
  const main = page.getByRole('main');
  const owner = main.getByRole('combobox', { name: 'Duty coordinator owner' });
  await owner.selectOption('lerato');
  await page.reload();
  assert.equal(await owner.inputValue(), 'thandi', 'Selecting a new owner should not reassign duty until saved');
  await owner.selectOption('lerato');
  await main.getByRole('button', { name: 'Assign duty' }).click();
  await page.reload();
  assert.equal(await owner.inputValue(), 'lerato');
  const note = main.getByRole('textbox', { name: 'Shift handover' });
  await note.fill('Review CB-021 with the hospital booker.');
  await main.getByRole('button', { name: 'Save handover note' }).click();
  await page.goto('/clerk');
  const handover = main.getByRole('region', { name: /Shift handover/ });
  await handover.getByRole('link', { name: 'CB-021' }).waitFor();
  assert.match(await handover.innerText(), /with the hospital booker/);
  await page.goto('/manager/duty');
  await note.fill('');
  await main.getByRole('button', { name: 'Save handover note' }).click();
  await page.goto('/clerk');
  await handover.waitFor();
  assert.match(await handover.innerText(), /No handover note/, 'Show that the previous note was cleared');
}

export async function checkPriorityDecision(page) {
  await page.goto('/manager/reviews');
  const main = page.getByRole('main');
  const note = main.getByRole('textbox', { name: /Review note/ });
  const query = main.getByRole('button', { name: 'Query' });
  await note.fill('  ');
  assert.ok(await query.isDisabled(), 'A query needs the reviewer’s own question');
  await note.fill('Can you confirm which call recorded the requested dates?');
  await query.click();
  await page.reload();
  await main.getByText(/Can you confirm which call/).waitFor();
  assert.equal(await query.count(), 0);
}

export async function checkRestore(page) {
  await page.goto('/manager/duty');
  const note = page.getByRole('textbox', { name: 'Shift handover' });
  const initial = await note.inputValue();
  const menu = page.getByRole('button', { name: /Switch workspace/ });
  const restore = page.getByRole('menuitem', { name: /Restore Friday/ });
  const dialog = page.getByRole('dialog', { name: 'Restore demo records?' });
  const saved = 'Review the unconfirmed hospital move with the duty coordinator.';
  await note.fill(saved);
  await page.getByRole('button', { name: 'Save handover note' }).click();
  await menu.click();
  await restore.click();
  assert.ok(await dialog.isVisible(), 'A single menu click should never replace a shift');
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await page.reload();
  assert.equal(await note.inputValue(), saved);
  await note.fill('Draft text');
  await menu.click();
  await restore.click();
  await dialog.getByRole('button', { name: 'Restore records' }).click();
  assert.equal(await note.inputValue(), initial, 'Discard draft fields when restoring a shift');
  await page.reload();
  assert.equal(await note.inputValue(), initial);
}

export async function checkReturnToReview(page) {
  const main = page.getByRole('main');
  for (const [route, label, sidebar] of [
    ['/clerk/openings/O-1', 'Back to opening', /Openings/],
    ['/surgeon/tasks/T-105', 'Back to request', /Inbox/],
  ]) {
    await page.goto(route);
    await main.getByRole('link', { name: /CB-/ }).first().click();
    await page.waitForURL(/\/cases\//);
    assert.equal(await main.getByRole('link', { name: label }).count(), 1);
    assert.match(await page.locator('.side [aria-current="page"]').innerText(), sidebar);
    await main.getByRole('link', { name: label }).click();
    await page.waitForURL(route);
  }
}

export async function checkClinicalSchedule(page) {
  for (const path of ['/surgeon/lists', '/anaesthetist/lists', '/pharmacy/schedule']) {
    await page.setViewportSize({ width: 360, height: 820 });
    await page.goto(path);
    const main = page.getByRole('main');
    const headings = main.getByRole('heading', { level: 2 });
    await headings.first().waitFor();
    const total = await headings.count();
    assert.ok(total > 1);
    assert.ok(await headings.first().locator('.num').evaluate(el => parseFloat(getComputedStyle(el).fontSize) >= 16),
      'Session dates must stand out from supporting text');
    const picker = main.getByRole('radiogroup', { name: 'Filter by session' });
    await picker.getByRole('radio', { name: /Wed 18 Mar/ }).click();
    assert.equal(await headings.count(), 1);
    await page.reload();
    await picker.getByRole('radio', { name: /Wed 18 Mar/, checked: true }).waitFor();
    assert.match(await headings.innerText(), /Wednesday 18 March/);
    if (path === '/pharmacy/schedule') {
      assert.doesNotMatch(await main.innerText(), /E\.F\.|Botha|Funding/);
    } else {
      const list = page.url();
      await main.getByRole('link', { name: /CB-029/ }).click();
      await main.getByRole('link', { name: 'Back to theatre lists' }).click();
      await page.waitForURL(list);
    }
    await picker.getByRole('radio', { name: 'All dates' }).click();
    assert.equal(await headings.count(), total);
    assert.ok(!new URL(page.url()).searchParams.has('session'));
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  }
  await page.setViewportSize({ width: 1280, height: 720 });
}

export async function checkOpeningStatus(page) {
  await page.goto('/clerk/openings');
  const main = page.getByRole('main');
  const unapproved = main.getByRole('link', { name: /O-2/ });
  assert.match(await unapproved.innerText(), /Awaiting manager/);
  await unapproved.click();
  await main.getByRole('heading', { name: /Tuesday 17 March/ }).waitFor();
  assert.doesNotMatch(await main.innerText(), /Staffed minutes|Latest safe offer/);
  assert.equal(await main.getByRole('button', { name: 'Offer' }).count(), 0);
  await page.goto('/manager/releases');
  const release = main.getByRole('button', { name: 'Return the time to the hospital' });
  await release.click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Reason').fill('Old reason');
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'hidden' });
  await release.click();
  assert.equal(await dialog.getByLabel('Reason').inputValue(), '', 'Cancelled reasons must be discarded');
  await dialog.getByLabel('Reason').fill('No team available for the additional time');
  await dialog.getByRole('button', { name: 'Return time' }).click();
  await main.getByText('Returned', { exact: true }).waitFor();
  await page.goto('/clerk/openings');
  await unapproved.click();
  await main.getByText('Returned', { exact: true }).waitFor();
  assert.doesNotMatch(await main.innerText(), /room and team staffed|Staffed minutes|Latest safe offer/);
  assert.equal(await main.getByRole('button', { name: 'Offer' }).count(), 0);
  await main.getByText('No team available for the additional time').waitFor();
}

export async function checkDemoLedger(page) {
  await page.goto('/finance');
  const main = page.getByRole('main');
  const episode = id => main.getByRole('row').filter({ hasText: id });
  const first = episode('EP-7712');
  const dialog = page.getByRole('dialog');
  const reference = dialog.getByLabel(/Ledger reference/);
  const amount = dialog.getByLabel(/Amount billed/);
  await first.getByRole('button', { name: 'Link ledger' }).click();
  await reference.fill('LG-43210');
  await amount.fill('123.45');
  assert.equal(await amount.inputValue(), '123.45', 'Never silently strip decimal separators');
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await episode('EP-7714').getByRole('button', { name: 'Link ledger' }).click();
  assert.equal(await reference.inputValue(), '', 'Keep drafts specific to one episode');
  assert.equal(await amount.inputValue(), '');
  await reference.fill('  LG-43211 ');
  for (const text of ['0', '1.299', '-123', '1e4', '123,45']) {
    await amount.fill(text);
    assert.ok(await dialog.getByRole('button', { name: 'Link entry' }).isDisabled());
  }
  await amount.fill('123.45');
  await dialog.getByRole('button', { name: 'Link entry' }).click();
  await episode('EP-7714').getByText(/123\.45/).waitFor();
  const find = main.getByRole('searchbox', { name: 'Find an episode' });
  await find.fill(' lg-43211 ');
  assert.equal(await main.locator('tbody tr').count(), 1);
  assert.ok(!page.url().toLowerCase().includes('43211'));
  await find.fill('EP-7722');
  const missing = episode('EP-7722');
  await missing.getByRole('button', { name: 'Ask theatre' }).click();
  await dialog.getByRole('textbox').fill('Please check the missing register entry');
  await dialog.getByRole('button', { name: 'Send query' }).click();
  await missing.getByText('Query open', { exact: true }).waitFor();
  assert.equal(await missing.getByRole('button', { name: 'Mark reconciled' }).count(), 0);
  await page.reload();
  await episode('EP-7714').getByText('LG-43211', { exact: true }).waitFor();
  assert.match(await episode('EP-7714').innerText(), /123\.45/);
}

export async function checkSlotOutcome(page) {
  await page.goto('/finance/slots');
  const main = page.getByRole('main');
  const review = main.getByRole('button', { name: /Record outcome/ });
  await main.getByText(/CB-016/).waitFor();
  assert.equal(await review.count(), 1, 'Only unresolved slots can be recorded');
  await review.click();
  const dialog = page.getByRole('dialog');
  assert.match(await dialog.innerText(), /CB-016/);
  const save = dialog.getByRole('button', { name: 'Save outcome' });
  assert.ok(await save.isDisabled());
  await dialog.getByRole('radiogroup', { name: 'Outcome for the former slot' }).getByText('Unused', { exact: true }).click();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await review.click();
  assert.ok(await save.isDisabled(), 'Dismissed selections should not be submitted on a second review');
  await dialog.getByRole('radiogroup', { name: 'Outcome for the former slot' }).getByText('Refilled', { exact: true }).click();
  await save.click();
  await dialog.waitFor({ state: 'hidden' });
  await page.reload();
  await main.getByText(/CB-016/).waitFor();
  assert.equal(await main.getByText('Refilled', { exact: true }).count(), 2);
  assert.equal(await review.count(), 0);
}

export async function checkLensUpdate(page) {
  await page.setViewportSize({ width: 390, height: 780 });
  await page.goto('/pharmacy');
  const requests = page.getByRole('region', { name: 'Assigned requests' });
  const first = requests.getByRole('button', { name: /CB-027/ });
  const second = requests.getByRole('button', { name: /CB-030/ });
  const dialog = page.getByRole('dialog');
  const order = dialog.getByText('On order', { exact: true });
  const reserved = dialog.getByText('In stock and reserved', { exact: true });
  const ref = dialog.getByLabel('Order or supplier reference');
  const eta = dialog.getByLabel('Supplier ETA');
  const record = dialog.getByRole('button', { name: 'Record' });
  await first.click();
  await order.click();
  await ref.fill('PO-342');
  await eta.fill('Tue 06:30');
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await second.click();
  await order.click();
  assert.equal(await eta.inputValue(), '', 'No delivery time should be supplied from another request');
  assert.equal(await ref.inputValue(), '');
  await ref.fill('PO-442');
  await reserved.click();
  assert.equal(await dialog.getByLabel('Stock reservation reference').inputValue(), '');
  assert.ok(await record.isDisabled(), 'A supplier reference is not a reservation');
  await order.click();
  await ref.fill('PO-442');
  await record.click();
  await second.getByText(/On order.*ETA pending/).waitFor();
  await first.click();
  await dialog.getByText(/PO-55821/).waitFor();
  await order.click();
  await ref.fill('PO-342');
  await eta.fill('Tue 06:30');
  await record.click();
  await page.reload();
  await first.click();
  await dialog.getByText(/Tue 06:30/).waitFor();
  assert.doesNotMatch(await dialog.innerText(), /Tue 07:00/);
  await reserved.click();
  await dialog.getByLabel('Stock reservation reference').fill('SR-331');
  await record.click();
  await page.getByText(/SR-331/).first().waitFor();
  assert.equal(await first.count(), 0);
}

export async function checkMembership(page) {
  await page.goto('/admin');
  const main = page.getByRole('main');
  const member = main.getByRole('row').filter({ hasText: 'Thandi M.' });
  const dialog = page.getByRole('dialog');
  const suspend = member.getByRole('button', { name: 'Suspend' });
  await suspend.click();
  assert.equal(await dialog.count(), 1, 'Review the named member before changing access');
  assert.match(await dialog.innerText(), /Thandi M\./);
  await page.keyboard.press('Escape');
  await member.getByText('Active', { exact: true }).waitFor();
  await suspend.click();
  await dialog.getByRole('button', { name: 'Suspend access' }).click();
  await member.getByText('Suspended', { exact: true }).waitFor();
  await member.getByRole('button', { name: 'Restore' }).click();
  await dialog.getByRole('button', { name: 'Restore access' }).click();
  await member.getByRole('button', { name: 'Grants' }).click();
  const save = dialog.getByRole('button', { name: 'Save grants' });
  assert.ok(await save.isDisabled());
  const grant = dialog.locator('.check').filter({ hasText: 'Manage tasks' });
  await grant.click();
  assert.ok(await save.isEnabled());
  await grant.click();
  assert.ok(await save.isDisabled(), 'Order alone is not a change in access');
  await dialog.getByRole('button', { name: 'Cancel' }).click();
}

export async function checkAuditSearch(page) {
  await page.goto('/admin/audit');
  const main = page.getByRole('main');
  await main.getByRole('heading', { name: 'Audit log' }).waitFor();
  const search = main.getByRole('searchbox', { name: 'Find an audit event' });
  assert.equal(await search.count(), 1);
  await search.fill(' cb-031 ');
  assert.ok(!page.url().includes('031'));
  await main.getByRole('combobox', { name: 'Person' }).selectOption({ label: 'Anele D.' });
  assert.equal(await main.locator('tbody tr').count(), 1);
  await main.getByText('Accepted task').waitFor();
  await search.fill('no such action');
  await main.getByText('No matching events').waitFor();
  await main.getByRole('button', { name: 'Clear filters' }).click();
  assert.equal(await search.inputValue(), '');
  assert.equal(await main.getByRole('combobox', { name: 'Person' }).inputValue(), 'all');
  assert.ok(await main.locator('tbody tr').count() > 1);
}

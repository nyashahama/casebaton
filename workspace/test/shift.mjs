// Populated Friday shift. Run with CHROME_BIN=... node workspace/test/shift.mjs.
// Use the same Vite config as the demo. No shared records, fixed port or real logins.
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { chromium } from '../../staffweb/node_modules/playwright-core/index.mjs';
import { checkAssignedWork, checkConfirmedHandover, checkOfferReceipt, checkSummaryFilters } from './role-dashboards.mjs';
import {
  checkActivePage, checkAuditSearch, checkCaseDirectories, checkClinicalSchedule, checkDemoLedger, checkEvidence,
  checkDutyOwner, checkExceptions, checkFrame, checkHandoffs, checkImport, checkMembership, checkPriorityDecision,
  checkOpeningStatus, checkQueueSearch, checkRelease, checkRestore, checkReturnToReview, checkSessionPicker, checkSlotOutcome,
  checkAttestationChoice, checkBookingReference, checkFundingRecord, checkLensUpdate, checkMissingPages, checkPriorityChoice, checkSearchLifetime,
  checkWeeklyReports, checkWrongNumber,
} from './screens.mjs';

process.chdir(fileURLToPath(new URL('..', import.meta.url)));
if (!process.env.CHROME_BIN) throw new Error('Set CHROME_BIN to the local Chrome or Chromium executable.');
const cacheDir = await mkdtemp(join(tmpdir(), 'casebaton-shift-'));

// A deadline keeps its visual meaning when staff go from Today to the full list.
async function deadlineColours(page, selector) {
  return page.locator(selector).evaluateAll(elements => {
    const colours = {};
    for (const el of elements) {
      const { color, backgroundColor } = getComputedStyle(el);
      colours[el.innerText] = [color, backgroundColor];
    }
    return colours;
  });
}

// Contrast themes can remove shadows and fill colours. Selection and input
// boundaries must survive when the operating system supplies the palette.
async function checkSystemColours(page) {
  await page.emulateMedia({ forcedColors: 'active' });
  await page.goto('/clerk?view=team&task=T-102');
  await page.getByRole('dialog').waitFor();
  const selected = page.locator('main [aria-current]');
  assert.equal(await selected.count(), 2);
  assert.ok(await selected.evaluateAll(rows => rows.every(row => {
    const style = getComputedStyle(row);
    return style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) >= 2;
  })), 'Both the queue and reviewed task need a visible marker in forced colours');
  await page.goto('/clerk/worklist');
  const everyDay = page.getByRole('radio', { name: 'Any day' });
  await everyDay.press('ArrowRight');
  const overdue = page.getByRole('radio', { name: /Overdue/ });
  const focus = await overdue.evaluate(el => getComputedStyle(el).outlineStyle);
  await page.keyboard.press('Tab');
  assert.notEqual(await overdue.evaluate(el => getComputedStyle(el).outlineStyle), focus,
    'A focused filter must be visually distinct from a selected filter');
  await everyDay.click();
  const completed = page.getByRole('checkbox', { name: 'Include resolved' });
  await completed.check();
  assert.ok(await completed.evaluate(el => el.checkVisibility({ checkOpacity: true }) && el.offsetWidth >= 16));
  await page.goto('/clerk/calls?c=C-1');
  const outcome = page.getByRole('radio', { name: 'No answer' });
  await outcome.click();
  assert.ok(await outcome.evaluate(el => getComputedStyle(el).outlineStyle !== 'none'));
  assert.ok(await page.getByRole('button', { name: 'Record outcome' }).isEnabled());
  await page.goto('/practice/tasks/T-102');
  const facility = page.getByRole('radio', { name: /Authorised facility decision/ });
  await facility.check();
  assert.ok(await facility.evaluate(el => el.checkVisibility({ checkOpacity: true }) && el.offsetWidth >= 16));
  await page.getByLabel('Decision reference').waitFor();
}

let server, browser;
try {
  server = await createServer({ cacheDir, server: { host: '127.0.0.1', port: 0 } });
  await server.listen();
  browser = await chromium.launch({ executablePath: process.env.CHROME_BIN });
  const errors = [];
  const freshShift = async () => {
    const tab = await browser.newPage({ baseURL: server.resolvedUrls.local[0], reducedMotion: 'reduce' });
    tab.on('pageerror', error => errors.push(error.message));
    tab.setDefaultTimeout(15000);
    return tab;
  };
  const page = await freshShift();
  await checkFrame(page);
  await checkWeeklyReports(page);
  await checkQueueSearch(page);
  await checkCaseDirectories(page);
  await checkSearchLifetime(page);
  await checkActivePage(page);
  await checkReturnToReview(page);
  await checkClinicalSchedule(page);
  await checkHandoffs(page);
  await checkEvidence(page);
  await checkAuditSearch(page);
  const returned = await freshShift();
  await checkSessionPicker(returned);
  await checkOpeningStatus(returned);
  await checkRestore(returned);
  await returned.close();
  // Keep the original shift intact. The demo stores mutations in this tab only.
  const edits = await freshShift();
  await checkImport(edits);
  await checkExceptions(edits);
  await checkWrongNumber(edits);
  await checkRelease(edits);
  await checkDemoLedger(edits);
  await checkSlotOutcome(edits);
  await checkDutyOwner(edits);
  await checkPriorityDecision(edits);
  await checkMembership(edits);
  await checkLensUpdate(edits);
  await checkFundingRecord(edits);
  await checkAttestationChoice(edits);
  await checkPriorityChoice(edits);
  await checkBookingReference(edits);
  await checkMissingPages(edits);
  await edits.close();
  await page.goto('/clerk');
  await page.locator('main h1').waitFor();
  assert.equal(await page.locator('main h1').innerText(), 'Today');
  const hold = page.getByRole('link', { name: /Contact on hold.*CB-021/ });
  assert.equal(await hold.getAttribute('href'), '/clerk/moves/M-2');
  assert.equal(await page.locator('main a[href="/clerk/moves/M-2"]').count(), 1);
  const call = page.locator('main a[href="/clerk/calls?c=C-1"]');
  await call.waitFor();
  assert.match(await call.innerText(), /CB-016/);
  assert.match(await call.innerText(), /14:30/);
  await page.evaluate(() => document.fonts.ready);
  const queues = page.getByRole('navigation', { name: 'Shift work' });
  await queues.getByRole('link', { name: /My work.*1 due soon/ }).waitFor();
  await queues.getByRole('link', { name: /Team.*1 overdue/ }).click();
  await page.getByRole('region', { name: 'Team' }).getByText('Overdue', { exact: true }).waitFor();
  assert.ok(await hold.isVisible(), 'Changing queues must keep contact holds visible');
  await queues.getByRole('link', { name: /My work/ }).click();
  await call.waitFor();
  const today = await deadlineColours(page, '.shift-due strong');
  assert.equal(new Set(['14:30', '15:30', 'Sat 12:00'].map(time => today[time][1])).size, 3,
    'Distinguish the next hour, later today and future days at a glance');
  await page.getByRole('link', { name: 'Full worklist' }).click();
  await page.locator('.due').first().waitFor();
  const worklist = await deadlineColours(page, '.due');
  for (const time of ['14:30', '15:30']) assert.deepEqual(today[time], worklist[time], 'Same deadline style for ' + time);
  await page.goBack();
  await call.waitFor();

  const session = page.getByRole('region', { name: 'Session overview' });
  assert.ok(await session.isVisible(), 'A clerk should be able to inspect the next session from Today');
  await session.getByRole('link', { name: /Needs checks.*3/ }).click();
  const panel = page.getByRole('tabpanel');
  await panel.waitFor();
  assert.equal(await panel.locator('.slot').count(), 3);
  assert.deepEqual(await panel.locator('.slot-case .ref').allTextContents(), ['CB-031', 'CB-019', 'CB-026']);
  await page.setViewportSize({ width: 320, height: 710 });
  const firstSlot = await panel.locator('.slot').first().boundingBox();
  assert.ok(firstSlot.y + firstSlot.height <= 710, 'Show the first match with its status on a small phone');
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.reload();
  await panel.waitFor();
  assert.equal(await panel.locator('.slot').count(), 3);
  await panel.getByRole('link', { name: 'Show all slots' }).click();
  assert.equal(await panel.locator('.slot').count(), 7);
  const slotFilters = panel.getByRole('navigation', { name: 'Filter session' });
  assert.ok(await slotFilters.isVisible(), 'Staff entering through Theatre lists need the same drill-down as Today');
  await slotFilters.getByRole('link', { name: /Released.*1/ }).click();
  assert.equal(await panel.locator('.slot').count(), 1);
  await panel.getByRole('link', { name: 'Review opening' }).click();
  await page.waitForURL('/clerk/openings/O-1');
  await page.getByRole('link', { name: 'Back to theatre lists' }).click();
  await panel.waitFor();
  assert.equal(await panel.locator('.slot').count(), 1);
  await slotFilters.getByRole('link', { name: /Needs checks.*3/ }).click();
  await panel.getByRole('link', { name: /CB-031/ }).click();
  await page.getByRole('link', { name: 'Back to theatre lists' }).click();
  await panel.waitFor();
  assert.equal(await panel.locator('.slot').count(), 3);
  await page.goto('/clerk');
  await session.getByRole('button', { name: 'Next session' }).click();
  await session.getByRole('link', { name: /Held.*1/ }).click();
  await panel.getByText('CB-021', { exact: true }).waitFor();
  assert.equal(await panel.locator('.slot').count(), 1, 'A held place cannot count as ready');
  await page.goBack();
  await session.getByText(/Tue 17 Mar/).waitFor();
  await session.getByRole('button', { name: 'Previous session' }).click();
  await session.getByText(/Mon 16 Mar/).waitFor();
  await queues.getByRole('link', { name: /Waiting/ }).click();
  const waiting = page.getByRole('region', { name: 'Waiting' });
  assert.match(await waiting.innerText(), /28 min/);
  assert.match(await waiting.innerText(), /Accepted 13:40/);
  assert.doesNotMatch(await waiting.innerText(), /No deadline/);
  await waiting.getByRole('link', { name: /Review move/ }).click();
  await page.getByRole('main').getByRole('heading', { name: /Move CB-018/ }).waitFor();
  assert.ok(await page.getByRole('link', { name: 'Back to waiting' }).isVisible());
  await page.getByRole('link', { name: 'Back to waiting' }).click();
  await waiting.waitFor();
  await queues.getByRole('link', { name: /My work/ }).click();
  await call.waitFor();

  for (const width of [1440, 1366, 1280, 1101, 1100, 1024, 768, 640, 414, 390, 360, 320]) {
    await page.setViewportSize({ width, height: 768 });
    const bounds = await call.boundingBox();
    assert.ok(bounds.y + bounds.height <= 768, 'First call is below the fold at ' + width);
    const title = await call.locator('.shift-work strong').boundingBox();
    const detail = await call.locator('.shift-work small').boundingBox();
    assert.ok(title.y + title.height <= detail.y + 1, 'The call title and case details ran together at ' + width);
    assert.ok(await page.getByText(/list needs rechecking/).isVisible());
    const clock = page.getByLabel('Current time');
    assert.ok(await clock.isVisible());
    const lines = await clock.locator('strong').evaluate(el => {
      const text = document.createRange();
      text.selectNodeContents(el);
      return new Set([...text.getClientRects()].map(rect => rect.top)).size;
    });
    assert.equal(lines, 1, 'The clock split the time and zone at ' + width);
    if (width < 1021) assert.ok(await page.locator('.top-role').isVisible(), 'The collapsed navigation lost the active facility and role');
    const clipped = await page.evaluate(() => [...document.querySelectorAll('main strong, main small, .shift-owner, .shift-action, .top, body')]
      .filter(el => el.scrollWidth > el.clientWidth + 1 && el.clientWidth > 0).map(el => el.className || el.textContent.slice(0, 50)));
    assert.deepEqual(clipped, [], 'Clipped text at ' + width + ': ' + clipped);
  }
  assert.ok(await page.getByRole('group', { name: 'Current time' }).isVisible());
  const menu = page.getByRole('button', { name: 'Open menu' });
  const brief = page.getByRole('button', { name: 'Shift briefing' });
  assert.ok(await brief.isVisible(), 'On a phone the session and handover must be reachable above a long queue');
  await brief.click();
  const briefRect = await session.boundingBox();
  const topRect = await page.locator('.top').boundingBox();
  assert.ok(briefRect.y >= topRect.height && briefRect.y < 400, 'The sticky bar must leave the overview visible');
  await page.getByRole('button', { name: 'Back to work' }).click();
  assert.ok(await brief.evaluate(el => el === document.activeElement));
  assert.ok((await call.boundingBox()).y < 768);
  await menu.click();
  await page.keyboard.press('Tab');
  assert.ok(await page.getByRole('dialog', { name: 'Workspace' }).evaluate(el => el.contains(document.activeElement)));
  await page.keyboard.press('Escape');
  assert.ok(await menu.evaluate(el => el === document.activeElement));
  const search = page.getByRole('combobox', { name: 'Search cases' });
  await page.keyboard.press('Control+k');
  assert.ok(await search.evaluate(el => el === document.activeElement), 'Keyboard search should focus the case field');
  await search.fill('CB-0');
  await search.press('Enter');
  assert.equal(new URL(page.url()).pathname, '/clerk', 'A partial reference must not open the first record');
  const second = await page.getByRole('option').nth(1).locator('.ref').innerText();
  await search.press('ArrowDown');
  await search.press('ArrowDown');
  await search.press('Enter');
  await page.waitForURL('/clerk/cases/' + second);
  await page.goBack();
  await search.fill('CB-021');
  assert.match(await page.getByRole('option').first().innerText(), /Contact on hold/);
  await search.press('Enter');
  await page.waitForURL('/clerk/cases/CB-021');
  assert.doesNotMatch(await page.locator('main').innerText(), /Ready for this booking/);
  await page.getByText(/Do not call to confirm/).first().waitFor();
  assert.ok(await page.getByRole('link', { name: 'Review held move' }).isVisible());
  await page.goBack();
  await page.getByText(/list needs rechecking/).click();
  await page.getByText(/Treat its rows as unconfirmed/).waitFor();
  const activeSession = page.getByRole('tab', { selected: true });
  assert.ok(await activeSession.evaluate(el => {
    const tab = el.getBoundingClientRect();
    const strip = el.parentElement.getBoundingClientRect();
    return tab.left >= strip.left - 1 && tab.right <= strip.right + 1;
  }), 'The recheck link must show the selected session, even on a phone');
  const sessionTabs = page.getByRole('tablist', { name: 'Session' });
  await activeSession.press('ArrowRight');
  assert.match(await page.evaluate(() => document.activeElement.innerText), /^Fri 20 Mar/);
  assert.match(await activeSession.innerText(), /^Thu 19 Mar/, 'Browsing dates must not change the list being reviewed');
  await page.keyboard.press('Enter');
  await page.waitForURL('/clerk/lists?session=fri20');
  assert.ok(await activeSession.evaluate(el => el === document.activeElement));
  await page.keyboard.press('Home');
  assert.match(await page.evaluate(() => document.activeElement.innerText), /^Mon 16 Mar/);
  await page.keyboard.press('ArrowLeft');
  assert.ok(await activeSession.evaluate(el => el === document.activeElement), 'The session strip wraps at the first date');
  await page.setViewportSize({ width: 1280, height: 768 });
  assert.ok(await sessionTabs.evaluate(el => el.scrollWidth <= el.clientWidth), 'All five sample sessions should fit on a laptop');
  await page.setViewportSize({ width: 320, height: 768 });
  await page.goto('/manager');
  const staffingDecision = page.locator('main a[href="/manager/releases?release=O-2"]');
  const staffingOwner = await staffingDecision.locator('.shift-owner').innerText();
  await staffingDecision.click();
  await page.getByText(/Tuesday 17 March/).first().waitFor();
  await page.getByRole('link', { name: 'Show all releases' }).waitFor();
  await page.goto('/manager/releases?release=not-present');
  await page.getByText('This release is no longer available').waitFor();
  assert.equal(await page.locator('main .row, main .card').count(), 0);
  await page.goto('/manager/reviews?review=not-present');
  await page.getByText('This priority review is no longer available').waitFor();
  assert.equal(await page.getByRole('textbox', { name: 'Review note' }).count(), 0);
  await page.goto('/manager/reviews');
  for (const name of ['Accept', 'Query']) {
    const action = page.getByRole('button', { name, exact: true });
    assert.equal(await action.evaluate(el => {
      const range = document.createRange();
      range.selectNodeContents(el);
      return range.getClientRects().length;
    }), 1, name + ' should fit on one line at phone width');
  }
  await page.goto('/clerk/lists/import');
  await page.locator('main h1').waitFor();
  for (const width of [320, 390, 768, 1024, 1366]) {
    await page.setViewportSize({ width, height: 768 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width, 'Hidden file selection controls must not stretch the page.');
  }
  await page.goto('/clerk/worklist');
  await page.setViewportSize({ width: 390, height: 844 });
  const firstTask = page.locator('.row').first();
  const deadline = await firstTask.locator('.due').boundingBox();
  const status = await firstTask.locator('.pill').boundingBox();
  assert.ok(Math.abs(deadline.y - status.y) < 5, 'Each mobile task starts with its deadline and status');
  await page.setViewportSize({ width: 1366, height: 768 });
  const dueToday = page.getByRole('radio', { name: 'Today', exact: true });
  await dueToday.focus();
  await dueToday.press('ArrowRight');
  assert.equal(await page.getByRole('radio', { name: 'Monday', exact: true }).getAttribute('aria-checked'), 'true');
  assert.equal(await page.evaluate(() => document.activeElement.innerText), 'Monday');
  await page.getByRole('radio', { name: 'Today', exact: true }).click();
  await page.getByLabel('Blocker', { exact: true }).selectOption('funding');
  assert.ok(new URL(page.url()).searchParams.get('kind') === 'funding');
  await page.reload();
  assert.equal(await page.getByLabel('Blocker', { exact: true }).inputValue(), 'funding');
  const results = page.locator('main [role="status"]').filter({ hasText: /open task/ });
  assert.equal(await page.locator('main .row').count(), 1);
  assert.match(await page.locator('main .ph').innerText(), /\b1 open task\b/, 'The heading should describe the filtered queue');
  assert.doesNotMatch(await results.innerText(), /1 overdue/);
  await page.getByRole('radio', { name: /Overdue/ }).click();
  await page.getByText('Nothing matches these filters').waitFor();
  assert.match(await results.innerText(), /0 open tasks/);
  await page.getByRole('button', { name: 'Clear filters' }).click();
  await page.getByText('Include resolved', { exact: true }).click();
  assert.match(await results.innerText(), /14 open tasks.*1 resolved/);
  await page.getByRole('radio', { name: /Overdue/ }).click();
  assert.deepEqual(await page.locator('main .row .due').allTextContents(), ['14:00'], 'Do not count completed work as overdue');
  await page.getByRole('radio', { name: /Next hour/ }).click();
  assert.deepEqual(await page.locator('main .row .due').allTextContents(), ['14:30', '15:00']);
  const review = page.getByRole('dialog');
  const currentRow = page.locator('main .row[aria-current="true"]');
  await firstTask.click();
  await review.waitFor();
  assert.ok(await review.evaluate(el => !el.matches(':modal')), 'Review should leave the laptop queue interactive');
  const openRecord = review.getByRole('button', { name: 'Open case record' });
  assert.ok(await openRecord.evaluate(el => el.getBoundingClientRect().bottom <= innerHeight),
    'The case link should be visible on opening a task without scrolling');
  assert.match(await currentRow.innerText(), /CB-031/);
  assert.match(await review.innerText(), /Booked Mon 16 Mar · 09:30/, 'Identify the booking separately from the task deadline');
  assert.ok((await currentRow.boundingBox()).x + (await currentRow.boundingBox()).width <= (await review.boundingBox()).x);
  const next = review.getByRole('button', { name: 'Next task' });
  const previous = review.getByRole('button', { name: 'Previous task' });
  assert.ok(await previous.isDisabled());
  await next.click();
  assert.ok(await next.isDisabled());
  assert.match(await currentRow.innerText(), /CB-027/);
  assert.match(await review.innerText(), /CB-027/);
  await previous.click();
  await review.getByRole('button', { name: 'Open case record' }).click();
  await page.waitForURL('/clerk/cases/CB-031');
  await page.goBack();
  await review.waitFor();
  assert.match(await review.innerText(), /CB-031/);
  assert.equal(await page.locator('main .row').count(), 2);
  await review.getByRole('button', { name: 'Open case record' }).click();
  await page.getByRole('link', { name: 'Back to worklist' }).click();
  await review.waitFor();
  await page.reload();
  await review.waitFor();
  assert.match(await review.innerText(), /CB-031/);
  await review.getByText('Manage task', { exact: true }).click();
  await review.getByLabel('Withdraw with reason', { exact: false }).fill('Draft reason');
  await page.keyboard.press('Control+k');
  assert.ok(await review.getByLabel('Withdraw with reason', { exact: false }).evaluate(el => el === document.activeElement),
    'A search shortcut should not steal focus from an edit');
  assert.ok(!page.url().includes('Draft'));
  await page.setViewportSize({ width: 320, height: 740 });
  await page.waitForSelector('dialog:modal');
  assert.equal(await review.getByLabel('Withdraw with reason', { exact: false }).inputValue(), 'Draft reason');
  const discard = page.getByRole('dialog', { name: 'Discard task changes?' });
  const keep = discard.getByRole('button', { name: 'Keep editing' });
  const discardChanges = discard.getByRole('button', { name: 'Discard changes' });
  const editingUrl = page.url();
  await next.click();
  assert.equal(page.url(), editingUrl, 'Next must not silently discard an edit');
  await keep.click();
  await discard.waitFor({ state: 'hidden' });
  const reason = review.getByLabel('Withdraw with reason', { exact: false });
  assert.equal(await reason.inputValue(), 'Draft reason');
  await reason.press('Escape');
  await discard.waitFor();
  await page.keyboard.press('Escape');
  await discard.waitFor({ state: 'hidden' });
  assert.equal(await reason.inputValue(), 'Draft reason');
  await next.click();
  await discardChanges.click();
  await review.getByText('Manage task', { exact: true }).click();
  assert.equal(await review.getByLabel('Withdraw with reason', { exact: false }).inputValue(), '', 'A reason must never transfer between tasks');
  await page.keyboard.press('Escape');
  await review.waitFor({ state: 'hidden' });
  assert.ok(await page.locator('main .row').last().evaluate(el => el === document.activeElement));
  await page.setViewportSize({ width: 1366, height: 768 });
  await firstTask.click();
  await review.getByText('Manage task', { exact: true }).click();
  await reason.fill('Still checking');
  await reason.press('Escape');
  await keep.click();
  await page.waitForFunction(() => document.activeElement?.closest('dialog.task-review') && document.activeElement.tagName === 'INPUT');
  assert.equal(await reason.inputValue(), 'Still checking');
  await review.getByRole('button', { name: 'Open case record' }).click();
  await discard.waitFor();
  await page.setViewportSize({ width: 390, height: 844 });
  await keep.click();
  await page.waitForSelector('dialog.task-review:modal');
  assert.equal(await reason.inputValue(), 'Still checking');
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.waitForSelector('dialog.task-review[open]:not(:modal)');
  await review.getByRole('button', { name: 'Open case record' }).click();
  await keep.click();
  assert.equal(page.url(), editingUrl);
  await page.locator('main .row').last().click();
  await keep.click();
  assert.equal(await reason.inputValue(), 'Still checking');
  await page.getByLabel('Blocker', { exact: true }).selectOption('lens');
  await discardChanges.click();
  assert.equal(await review.count(), 0, 'Changing a filter should close the old selection');
  assert.deepEqual(await page.locator('main .row .due').allTextContents(), ['15:00']);
  await page.getByRole('button', { name: 'Clear filters' }).click();
  assert.equal(new URL(page.url()).search, '');
  await page.goto('/booker');
  const heldMove = page.getByRole('link', { name: /CB-021/ });
  const proposedMove = page.getByRole('link', { name: /CB-018/ });
  assert.match(await heldMove.innerText(), /Original place[\s\S]*Fri 20 Mar · 10:00[\s\S]*Proposed place[\s\S]*Tue 17 Mar · 12:00/);
  assert.match(await heldMove.innerText(), /Do not call to confirm/);
  assert.match(await heldMove.innerText(), /Submitted 41 min ago/);
  assert.match(await proposedMove.innerText(), /Accepted 28 min ago/);
  assert.ok((await heldMove.boundingBox()).y < (await proposedMove.boundingBox()).y);
  await heldMove.click();
  await page.waitForURL('/booker/moves/M-2');
  const stages = page.getByRole('list', { name: 'Move progress' });
  assert.match(await stages.innerText(), /Submitted\s*13:27/);
  assert.equal(await stages.getByText('Confirmed', { exact: true }).count(), 0, 'A missing response must not imply confirmation');
  assert.ok(await page.getByRole('button', { name: 'Confirm move' }).isDisabled());
  await page.getByRole('link', { name: 'Booking queue', exact: true }).last().click();
  await proposedMove.click();
  await page.waitForURL('/booker/moves/M-1');
  assert.match(await stages.innerText(), /Accepted\s*13:40/);
  assert.doesNotMatch(await stages.innerText(), /Submitted|Confirmed/);
  await page.goto('/clerk/reserve');
  const heldRow = page.getByRole('row').filter({ hasText: 'CB-021' });
  assert.match(await heldRow.innerText(), /Move pending/);
  assert.doesNotMatch(await heldRow.innerText(), /All verified/);
  await page.goto('/clerk/calls?c=C-1');
  await page.getByRole('radio', { name: 'No answer' }).click();
  const saveOutcome = page.getByRole('button', { name: 'Record outcome' });
  assert.ok(await saveOutcome.isEnabled());
  await page.getByRole('button', { name: /Call J.R./ }).click();
  assert.ok(await saveOutcome.isDisabled(), 'An outcome selected for a previous recipient must never transfer');
  await page.reload();
  await page.getByRole('heading', { name: /Call J.R./ }).waitFor();
  await page.goto('/clerk/calls?c=unavailable');
  await page.getByText('This call is no longer available').waitFor();
  assert.equal(await saveOutcome.count(), 0, 'An old link cannot default to a different patient');
  await page.goto('/clerk?view=team');
  const team = page.getByRole('region', { name: 'Team' });
  await team.getByRole('button').first().click();
  await next.click();
  assert.match(await review.innerText(), /CB-031/);
  assert.ok(await hold.isVisible(), 'The contact hold stays in view while reviewing the team queue');
  await page.setViewportSize({ width: 1160, height: 768 });
  const dock = await review.boundingBox();
  assert.ok(dock.y >= 0 && dock.y < 300 && dock.x > (await team.boundingBox()).x,
    'The review must stay beside the queue at the first docked width');
  assert.ok(!await brief.isVisible(), 'A hidden briefing must not have an active shortcut');
  await page.keyboard.press('Escape');
  await review.waitFor({ state: 'hidden' });
  assert.ok(await brief.isVisible(), 'The briefing should return after review');
  await page.setViewportSize({ width: 1366, height: 768 });
  assert.ok(await team.getByRole('button').nth(1).evaluate(el => el === document.activeElement));
  await team.getByRole('button').first().click();
  await team.getByRole('button').last().click();
  await page.keyboard.press('Escape');
  await review.waitFor({ state: 'hidden' });
  assert.ok(await team.getByRole('button').last().evaluate(el => el === document.activeElement));
  await page.goto('/clerk/worklist');
  await page.setViewportSize({ width: 1366, height: 768 });
  await search.fill('CB-021');
  await page.locator('.user-btn').click();
  await page.getByRole('menuitem', { name: /Use light appearance/ }).click();
  await page.locator('html[data-appearance="light"]').waitFor();
  await page.addInitScript(() => {
    const observer = new MutationObserver(() => {
      if (!document.querySelector('main h1')) return;
      window.firstAppearance = document.documentElement.dataset.appearance ?? 'dark';
      const due = document.querySelector('.shift-due .due-plain');
      if (due) window.firstDeadlineColor = getComputedStyle(due).color;
      observer.disconnect();
    });
    observer.observe(document, { subtree: true, childList: true });
  });
  await page.goto('/clerk');
  await page.locator('main h1').waitFor();
  assert.equal(await page.evaluate(() => window.firstAppearance), 'light', 'Apply the chosen appearance before showing work');
  const firstColor = await page.evaluate(() => window.firstDeadlineColor);
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  assert.equal(firstColor, await page.locator('.shift-due .due-plain').first().evaluate(el => getComputedStyle(el).color),
    'Reduced motion must not fade a deadline from the previous theme');
  await page.locator('.user-btn').click();
  await page.getByRole('menuitem', { name: /Finance/ }).click();
  await page.waitForURL('/finance');
  await page.locator('main h1').waitFor();
  assert.equal(await search.count(), 0);
  const episode = page.locator('main tbody tr').filter({ hasText: 'EP-7711' });
  const reconcile = episode.getByRole('button', { name: 'Mark reconciled' });
  assert.deepEqual({
    staffingOwner,
    listWarningsInFinance: await page.getByText(/list needs rechecking/).count(),
    statusLabels: await episode.getByText('Awaiting remittance', { exact: true }).count(),
    reconcileActions: await reconcile.count(),
  }, { staffingOwner: 'You', listWarningsInFinance: 0, statusLabels: 1, reconcileActions: 1 });
  await reconcile.click();
  await episode.waitFor({ state: 'detached' });
  await page.getByRole('radio', { name: 'All', exact: true }).click();
  await episode.getByText('Reconciled', { exact: true }).waitFor();
  await page.locator('.user-btn').click();
  await page.getByRole('menuitem', { name: /Theatre clerk/ }).click();
  await page.waitForURL('/clerk');
  assert.equal(await search.inputValue(), '');
  // Reconciliation above persists for this tab. Check the original queues in a fresh shift.
  const roles = await freshShift();
  await checkAssignedWork(roles);
  await checkSummaryFilters(roles);
  await checkConfirmedHandover(roles);
  await checkOfferReceipt(roles);
  await checkSystemColours(page);
  assert.deepEqual(errors, []);
  console.log('Shift navigation, hold, deadlines, keyboard focus and 12 layout widths passed');
} finally {
  await browser?.close();
  await server?.close();
  await rm(cacheDir, { recursive: true, force: true });
}

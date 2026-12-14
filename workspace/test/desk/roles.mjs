import assert from 'node:assert/strict';

// The rest of the shift: list rechecks, queues, practice evidence, import rows, the manager's
// release, a rejected hospital change, a separate contact hold, finance and site administration.
export async function checkRoles(desk) {
  const p = await desk.open('/clerk');
  const btn = (name) => p.getByRole('button', { name, exact: typeof name === 'string' }).first();
  const click = (name) => btn(name).click();
  const see = (text) => p.getByText(text, { exact: typeof text === 'string' }).first().waitFor();
  const tick = (name) => p.getByRole('checkbox', { name }).check();
  const role = async (name) => {
    await click('Switch workspace');
    await click('View as ' + name);
  };

  await click('Recheck Thursday list');
  await see('Recheck the hospital list');
  await click('Recheck list');
  assert.equal(await btn('Recheck Thursday list').count(), 0);
  await click('Worklist');
  await click(/^Waiting 1$/);
  await see('29 min');
  await click(/^Team 13$/);
  await see('Overdue');
  await click('Today');
  await p.locator('[data-time="4890"]').click();
  await click(/Verify funding for Monday/);
  await click('Switch to Anele D.');
  await p.waitForURL(/\/practice$/);
  await click('Use example AUTH-88901');
  await tick(/I checked the evidence/);
  await click('Verify funding');
  await see('Task closed');
  await click('Close details');
  await role('Thandi M.');
  assert.ok(await btn(/CB-031 · L.K. · Ready/).isVisible());
  await click('Import issues');
  await p.locator('.table-row').first().click();
  await click('Reject row');
  await click('Confirm rejection');
  await see('Import row 9');
  await click('Confirm rejection');
  await click('Today');
  assert.equal(await p.locator('.next-row').filter({ hasText: 'Resolve import issues' }).count(), 0);
  console.log('✓ Recheck, waiting and team queues, practice verification and import exceptions');

  await role('Lerato N.');
  await click(/Check staffing for Tue/);
  assert.equal(await btn('Approve 45 minutes').isDisabled(), true);
  await tick(/Surgeon available/);
  await tick(/Anaesthesia cover/);
  await tick(/Recovery capacity/);
  await click('Approve 45 minutes');
  await role('Thandi M.');
  await click(/Tue 17 Mar 11:15 · Open slot/);
  await click('Review offer for Q.D.');
  await tick(/Identity checked/);
  await tick(/Both dates explained/);
  await click('Record provisional offer');
  await click('Accepted');
  await click('Switch to Sipho');
  await tick(/Instruction recorded/);
  await click('Record hospital change');
  await click('Hospital rejected the change');
  await click('Record rejection');
  await see('Original booking kept');
  await click('Switch to Thandi');
  await tick(/Identity checked/);
  await see(/We could not move your operation/);
  await click('Wrong number');
  await see('Contact on hold');
  await click('Back to my work');
  await click('Notifications');
  await see('CB-040 · Check phone number');
  await p.keyboard.press('Escape');
  console.log('✓ Manager approval, Tuesday offer, rejection, retained date, separate contact hold');

  await p.start('/finance');
  await click(/EP-7712/);
  await p.getByLabel('Ledger reference', { exact: true }).fill('LG-30245');
  await p.getByLabel('Amount in rand').fill('11890.50');
  await click('Link ledger entry');
  await tick(/remittance matches/);
  await click('Mark reconciled');
  await click('Close details');
  await click(/^Reconciled/);
  await see(/EP-7712/);
  await click('Slot outcomes');
  await p.waitForURL(/\/finance\/slots$/);
  await p.locator('.table-row').first().click();
  await p.getByLabel('Evidence or reference').fill('Demo hospital register H-250');
  await click('Record outcome');
  await click('Close details');
  assert.equal(await p.locator('.state').filter({ hasText: 'Refilled' }).count(), 2);
  console.log('✓ Ledger link, remittance, former place tracked separately');

  await p.start('/admin');
  await p.locator('.table-row').filter({ hasText: 'Anele D.' }).click();
  await click('Suspend access');
  await click('Confirm');
  await click('Close details');
  await click('Switch workspace');
  assert.equal(await btn('View as Anele D.').isDisabled(), true);
  await p.keyboard.press('Escape');
  await click('Audit log');
  await see(/Suspended member/);
  console.log('✓ Workspace switch respects member status and the audit log records the change');

  await p.reload();
  await p.getByRole('heading', { name: 'Audit log' }).first().waitFor();
  await see(/Suspended member/);
  console.log('✓ Recorded actions and the current page survive a reload in the same tab');
  await p.goto(desk.base + '/practice');
  await p.locator('main').waitFor();
  assert.equal(new URL(p.url()).pathname, '/admin', 'A direct address cannot reopen a suspended workspace');

  await p.start('/clerk/openings/O-1');
  await see('Who can take this slot?');
  await click('Close details');
  await p.waitForURL(/\/clerk\/openings$/);
  await p.goto(desk.base + '/booker/cases/CB-999');
  await p.waitForURL(/\/booker$/);
  console.log('✓ An address opens the record it names, and forgets it once closed or missing');
  assert.deepEqual(p.faults, []);
  await p.close();
}

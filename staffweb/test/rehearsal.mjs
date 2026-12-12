// Drive the same staff pages two people would open. All records come from the test server.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {readFile} from 'node:fs/promises'
import path from 'node:path'
import {chromium} from 'playwright-core'

const origin = process.env.STAFF_URL
const files = process.env.STAFF_FILES
const accounts = JSON.parse(await readFile(path.join(files, 'accounts.json'), 'utf8'))
const browser = await chromium.launch({executablePath: process.env.CHROME_BIN})

async function signIn(name, width) {
  // Each page gets a new browser context so the clerk and liaison have separate cookies.
  const page = await browser.newPage({viewport: {width, height: 900}})
  await page.goto(origin + '/staff')
  await page.getByLabel('Username').waitFor()
  await capture(page, 'staff-signin-' + width)
  await page.keyboard.press('Tab')
  assert.equal(await page.locator(':focus').innerText(), 'Skip to content')
  await page.keyboard.press('Enter')
  assert.equal(await page.locator(':focus').getAttribute('id'), 'main')
  await page.getByLabel('Username').fill(name)
  await page.getByLabel('Password').fill(accounts[name])
  await page.getByRole('button', {name:'Sign in'}).click()
  await page.getByRole('heading', {name:'Theatre worklist'}).waitFor()
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
  return page
}

async function upload(page, revision, outcome) {
  await page.goto(origin + '/staff/upload')
  const dir = path.join(files, 'revision-' + revision)
  await page.getByLabel('Manifest (JSON)').setInputFiles(path.join(dir,'manifest.json'))
  await page.getByLabel('Roster (CSV)').setInputFiles(path.join(dir,'roster.csv'))
  await page.getByRole('button',{name:'Upload list'}).click()
  const receipt = page.getByText('Revision ' + revision + ' was ' + outcome + '.', {exact:false})
  await receipt.waitFor()
  assert.ok(await receipt.evaluate(el => el.getBoundingClientRect().bottom <= innerHeight),
    'The upload result must be visible after submission')
  return page.url()
}

async function capture(page, name) {
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), name + ' must fit the viewport')
  if (process.env.STAFF_SCREENSHOTS) {
    await page.screenshot({path: path.join(process.env.STAFF_SCREENSHOTS, name + '.png')})
  }
}

// This login is the disposable test owner. Only the test can change grants.
function sql(statement) {
  return execFileSync(process.env.PSQL, ['-XqAt','-v','ON_ERROR_STOP=1','-c',
    "SET search_path=casebaton,fixture,public; SET app.facility='00000000-0000-4000-8000-000000000001';" + statement],
    {encoding:'utf8'}).trim()
}

function savedCounts() {
  return sql(`SELECT (SELECT count(*) FROM readiness_evidence),
    (SELECT count(*) FROM command_receipt WHERE operation='record_case_evidence'),
    (SELECT count(*) FROM task_revision WHERE task_id=id(100) AND state='resolved'),
    (SELECT count(*) FROM audit_event a JOIN command_receipt c ON (a.facility_id,a.command_id)=(c.facility_id,c.id)
     WHERE c.operation='record_case_evidence')`).split('|').map(Number)
}

async function fillApproval(page, day, observedAt) {
  await page.getByLabel('Issuer').fill('SCHEME1')
  await page.getByLabel('Source reference').fill('APP-91')
  await page.getByLabel('Observed at', {exact:false}).fill(observedAt)
  await page.getByLabel('Valid from').fill(day)
  await page.getByLabel('Valid through').fill(day)
}

try {
  const clerk = await signIn('clerk', 1440)
  const liaison = await signIn('liaison', 390)
  const sourcesURL = origin + '/v1/facilities/F1/sources'
  const catalogue = await clerk.request.get(sourcesURL)
  assert.equal(catalogue.status(), 200)
  const theatre = (await catalogue.json()).items.find(source => source.sourceRef === 'theatre')
  assert.ok(theatre, 'the clerk can find the rehearsal theatre source')
  const options = await clerk.request.get(sourcesURL + '/' + theatre.sourceId + '/intake-options')
  assert.equal(options.status(), 200, 'the signed-in rehearsal clerk can start intake')
  const intake = await options.json()
  assert.equal(intake.canRegisterSession && intake.canRegisterCase, true)
  assert.ok(intake.roomRefs.length && intake.surgeonRefs.length)
  assert.ok(intake.practices.some(practice =>
    practice.clinicalOwners.some(staff => staff.subject === 'supervisor') &&
    practice.fundingLiaisons.some(staff => staff.subject === 'liaison')))
  await clerk.getByText('No list published', {exact:true}).first().waitFor()
  await capture(clerk, 'staff-empty')
  assert.equal(await liaison.getByRole('link',{name:'Upload list'}).count(),0)
  await clerk.setViewportSize({width:320, height:660})
  await upload(clerk,7,'published')
  await capture(clerk, 'staff-published-320')
  await clerk.setViewportSize({width:1440, height:900})
  await capture(clerk, 'staff-published')
  await liaison.reload()
  await liaison.getByRole('link',{name:'Open case W1'}).waitFor()
  await capture(liaison, 'staff-work-390')
  await liaison.getByRole('link',{name:'Open case W1'}).click()
  await liaison.getByLabel('Provider',{exact:true}).waitFor()
  assert.equal(await liaison.getByLabel('Provider',{exact:true}).inputValue(), 'DR4')
  await capture(liaison, 'staff-form-390')
  const jump = liaison.getByRole('link',{name:'Go to verification form'})
  assert.ok(await jump.isVisible(), 'The form must be reachable without scrolling past the entire history')
  await jump.click()
  assert.equal(await liaison.locator(':focus').innerText(), 'Record funding verification')
  await capture(liaison, 'staff-entry-390')
  const caseURL = liaison.url()
  const day = JSON.parse(await readFile(path.join(files,'revision-7/manifest.json'),'utf8')).windowStart.slice(0,10)
  const recent = new Date(Date.now()-60_000).toISOString()
  await fillApproval(liaison,day,recent)
  const before = savedCounts()
  const rejected = await upload(clerk,8,'rejected')
  await clerk.getByText('End time must follow start time (record 2).', {exact:false}).waitFor()
  await clerk.getByText('The worklist is showing revision 7.', {exact:false}).waitFor()
  await capture(clerk,'clerk-rejection')
  await upload(clerk,9,'published')
  await clerk.goto(rejected)
  await clerk.getByText('Revision 8 was rejected. The worklist is showing revision 9.').waitFor()
  const saveButton = liaison.getByRole('button',{name:'Save funding verification'})
  // An ISO timestamp from a clock can include milliseconds. Confirm the browser accepts the input.
  const invalid = await liaison.locator('form input:invalid').evaluateAll(inputs => inputs.map(input => input.name))
  assert.deepEqual(invalid, [], 'staff form rejected a valid field')
  const staleReply = liaison.waitForResponse(r => r.url().endsWith('/evidence') && r.request().method() === 'POST')
  await saveButton.click()
  assert.equal((await staleReply).status(),412)
  await liaison.getByText('The booking changed. Review the current provider before saving.').waitFor()
  assert.deepEqual(savedCounts(),before)
  await capture(liaison,'liaison-stale')
  await liaison.getByRole('button',{name:'Review updated booking'}).click()
  await liaison.getByLabel('Provider',{exact:true}).waitFor()
  assert.equal(await liaison.getByLabel('Provider',{exact:true}).inputValue(),'DR5')

  // Even on the current form an old observation cannot close the task.
  await fillApproval(liaison,day,new Date(Date.now()-3*86_400_000).toISOString())
  const expiredReply = liaison.waitForResponse(r => r.url().endsWith('/evidence'))
  await saveButton.click()
  const expired = await expiredReply
  assert.equal(expired.status(),422)
  const problem = await expired.json()
  assert.equal(problem.reason, 'funding_observation_stale')
  assert.ok(problem.owner)
  await liaison.getByRole('alert').filter({hasText:'Contact ' + problem.owner + '.'}).waitFor()
  assert.deepEqual(savedCounts(),before)
  await fillApproval(liaison,day,recent)

  // Deliver this save to the real API, then interrupt only the reply to the browser.
  let receiptKey
  let committed
  await liaison.route('**/cases/*/evidence',async route => {
    receiptKey = route.request().headers()['idempotency-key']
    const result = await route.fetch()
    committed = result.status()
    await route.abort('connectionreset')
  },{times:1})
  await saveButton.click()
  const recovery = liaison.getByRole('button',{name:'Recover funding receipt'})
  await recovery.waitFor()
  assert.equal(committed,200)
  await recovery.click()
  const savedNotice = liaison.getByText('Save receipt recovered.',{exact:false})
  await savedNotice.waitFor()
  await liaison.getByText('Funding verified for',{exact:false}).waitFor()
  await liaison.getByText('APP-91',{exact:true}).waitFor()
  assert.equal(await savedNotice.evaluate(message => {
    const bounds = message.getBoundingClientRect()
    return bounds.top >= 0 && bounds.bottom <= innerHeight
  }), true, 'the mobile user can see the recovered receipt after pressing Save')
  assert.deepEqual(savedCounts(),before.map(n => n+1))
  await capture(liaison,'liaison-verified')
  await clerk.goto(origin+'/staff')
  await clerk.getByText('No outstanding tasks in this view.').waitFor()
  await clerk.getByRole('button',{name:'All tasks'}).click()
  await clerk.getByRole('link',{name:'Open case W1'}).waitFor()
  await capture(clerk,'staff-work-1440')
  await clerk.getByRole('link',{name:'Open case W1'}).click()
  await clerk.getByText('Funding verified for',{exact:false}).waitFor()
  assert(!((await clerk.locator('main').innerText()).includes('APP-91')))
  assert.equal(await clerk.getByLabel('Source reference').count(),0)
  await capture(clerk,'clerk-verified')
  await clerk.getByRole('main').getByRole('link',{name:/Worklist/}).click()
  await clerk.getByRole('heading',{name:'Theatre worklist'}).waitFor()
  await clerk.getByRole('button',{name:'All tasks'}).waitFor()
  assert.equal(await clerk.getByRole('button',{name:'All tasks'}).getAttribute('aria-pressed'), 'true',
    'Returning from a case should preserve the selected worklist view')
  await clerk.getByRole('link',{name:'Open case W1'}).waitFor()
  // Also check the API response. Hiding the reference in HTML would not protect it.
  const id = new URL(caseURL).pathname.split('/').pop()
  const caseAPI = origin+'/v1/facilities/F1/cases/'+id
  assert(!((await (await clerk.request.get(caseAPI)).text()).includes('APP-91')))
  const otherSite = await liaison.request.get(caseAPI.replace('/F1/','/F2/'))
  assert.equal(otherSite.status(),404)
  assert.equal((await liaison.request.post(caseAPI+'/evidence',{data:{}})).status(),403)

  sql("UPDATE staff_grant SET revoked_at=clock_timestamp(),revoked_by=id(13) WHERE staff_id=id(11) AND capability='verify_funding'")
  const denied = await liaison.request.get(origin+'/v1/facilities/F1/command-receipt',
    {headers:{'Command-Operation':'record_case_evidence','Idempotency-Key':receiptKey}})
  assert.equal(denied.status(),403)
  await liaison.bringToFront()
  await liaison.evaluate(() => window.dispatchEvent(new Event('focus')))
  await liaison.getByText('APP-91',{exact:true}).waitFor({state:'detached'})
  assert(!((await (await liaison.request.get(caseAPI)).text()).includes('APP-91')))
  assert.deepEqual(savedCounts(),before.map(n => n+1))
  // The audit identifies who read the case and who was refused a receipt. It carries no approval reference.
  assert.equal(sql(`SELECT EXISTS (SELECT 1 FROM audit_event WHERE principal_id=id(11)
    AND action='read' AND object_kind='case' AND object_ref='${id}' AND outcome='allowed')`), 't', 'missing case read audit')
  assert.equal(sql(`SELECT EXISTS (SELECT 1 FROM audit_event WHERE principal_id=id(11)
    AND action='read' AND object_kind='command_receipt' AND outcome='denied')`), 't', 'missing denied receipt audit')
  assert.equal(sql("SELECT count(*) FROM audit_event a WHERE row_to_json(a)::text LIKE '%APP-91%'"), '0')
  console.log('PASS clerk revisions 7/8/9, stale and expired funding checks, one committed save after a dropped reply, masked clerk view and revoked receipt')
} finally {
  await browser.close()
}

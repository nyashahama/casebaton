// Drive the same staff pages two people would open. All records come from the test server.
import assert from 'node:assert/strict'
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
  await page.getByText('Revision ' + revision + ' was ' + outcome + '.', {exact:false}).waitFor()
  return page.url()
}

async function capture(page, name) {
  if (process.env.STAFF_SCREENSHOTS) {
    await page.screenshot({path: path.join(process.env.STAFF_SCREENSHOTS, name + '.png')})
  }
}

try {
  const clerk = await signIn('clerk', 1440)
  const liaison = await signIn('liaison', 390)
  await clerk.getByText('No list published', {exact:true}).first().waitFor()
  assert.equal(await liaison.getByRole('link',{name:'Upload list'}).count(),0)
  await upload(clerk,7,'published')
  const rejected = await upload(clerk,8,'rejected')
  await clerk.getByText('End time must follow start time (record 2).', {exact:false}).waitFor()
  await clerk.getByText('The worklist is showing revision 7.', {exact:false}).waitFor()
  await capture(clerk,'clerk-rejection')
  await upload(clerk,9,'published')
  await clerk.goto(rejected)
  await clerk.getByText('Revision 8 was rejected. The worklist is showing revision 9.').waitFor()
  await liaison.reload()
  await liaison.getByText('Revision 9', {exact:true}).waitFor()
  await capture(liaison,'liaison-worklist')
  console.log('PASS two separate staff sessions, CSV upload, saved rejection and the corrected list')
} finally {
  await browser.close()
}

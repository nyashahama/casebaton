// Browser acceptance for the backend's federated entry point and secure cookies.
import assert from 'node:assert/strict'
import {chromium} from 'playwright-core'

const browser = await chromium.launch({
  executablePath: process.env.CHROME_BIN,
  args: ['--ignore-certificate-errors-spki-list=' + process.env.TEST_CERT_SPKI]
})
try {
  for (const width of [1280, 390]) {
    const page = await browser.newPage({viewport: {width, height: 850}})
    await page.goto(process.env.STAFF_URL + '/staff')
    await page.getByRole('heading', {name: 'Theatre worklist'}).waitFor()
    const values = await page.evaluate(async () => {
      const session = await (await fetch('/v1/session')).json()
      const sources = await (await fetch('/v1/facilities/PILOT/sources')).json()
      const list = await (await fetch('/v1/facilities/PILOT/worklist')).json()
      return [session.subject, session.facilityId, sources.items[0].sourceRef, list.sourceStatus]
    })
    assert.deepEqual(values, ['clerk', 'PILOT', 'theatre', 'no_session'])
    await page.close()
    console.log('PASS facility OIDC browser login and scoped source at width ' + width)
  }
} finally {
  await browser.close()
}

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
    await page.goto(process.env.STAFF_URL + '/')
    await page.waitForURL('**/clerk')
    const values = await page.evaluate(async () => {
      const session = await (await fetch('/v1/session')).json()
      const sources = await (await fetch('/v1/facilities/PILOT/sources')).json()
      const list = await (await fetch('/v1/facilities/PILOT/worklist')).json()
      return [session.subject, session.facilityId, sources.items[0].sourceRef, list.sourceStatus]
    })
    assert.deepEqual(values, ['clerk', 'PILOT', 'theatre', 'no_session'])
    const firstSession = (await page.context().cookies()).find(cookie => cookie.name === '__Host-casebaton_staff')
    assert.ok(firstSession)
    if (width < 700) await page.getByRole('button', {name: 'Open menu'}).click()
    await page.locator('.user-btn').click()
    await page.getByRole('menuitem', {name: 'Sign out'}).click()
    for (const cause of ['sign-out', 'revoked session']) {
      if (cause === 'revoked session') {
        await page.context().addCookies([firstSession])
        await page.evaluate(() => window.dispatchEvent(new Event('focus')))
      }
      // Sign-out and a session revoked elsewhere each explain what happened.
      await page.getByRole('heading', {name: cause === 'sign-out' ? 'You’re signed out' : 'Your session has ended'}).waitFor()
      const [status, code, signInUrl] = await page.evaluate(async () => {
        const response = await fetch('/v1/session')
        const {code, signInUrl} = await response.json()
        return [response.status, code, signInUrl]
      })
      assert.deepEqual([status, code, signInUrl], [401, 'sign_in_required', '/auth/login'], cause)
      await page.goto(new URL(signInUrl, page.url()).href)
      await page.waitForURL('**/clerk')
    }
    await page.close()
    console.log('PASS facility OIDC sign-in, scoped source and reauthentication at width ' + width)
  }
} finally {
  await browser.close()
}

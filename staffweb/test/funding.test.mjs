import assert from 'node:assert/strict'
import test from 'node:test'

const session = { facilityId: 'F1', csrfToken: 'test-token' }
const body = {
  kind: 'funding', bookingId: 'B17', status: 'approved',
  issuer: 'SCHEME1', sourceRef: 'APP-91', observedAt: '2027-01-07T11:00:00+02:00',
  scope: {
    facilityId: 'F1', planId: 'A', providerId: 'DR5', procedure: 'CATARACT', side: 'left',
    validFrom: '2027-01-11', validThrough: '2027-01-11',
  },
}

test('funding submission sends the ETag seen by the liaison and a stable command key', async () => {
  const { saveFunding, RequestError } = await import('../src/api.ts')
  await assert.rejects(saveFunding(session, 'D', '"3"', 'verify-D-9', body, async (url, init) => {
    assert.equal(url, '/v1/facilities/F1/cases/D/evidence')
    assert.equal(init.headers.get('If-Match'), '"3"')
    assert.equal(init.headers.get('Idempotency-Key'), 'verify-D-9')
    assert.equal(init.headers.get('X-CSRF-Token'), 'test-token')
    assert.deepEqual(JSON.parse(init.body), body)
    return Response.json({ code: 'version_changed', currentVersion: 4 }, { status: 412 })
  }), (error) => error instanceof RequestError && error.status === 412 && error.problem.code === 'version_changed')
})

test('funding receipt recovery retries the exact submission only when receipt lookup misses', async () => {
  const { recoverFunding } = await import('../src/api.ts')
  const paths = []
  const result = await recoverFunding(session, 'D', '"4"', 'verify-D-9', body, async (url, init) => {
    paths.push(url)
    assert.equal(init.headers.get('Idempotency-Key'), 'verify-D-9')
    if (paths.length === 1) {
      assert.equal(init.headers.get('Command-Operation'), 'record_case_evidence')
      return Response.json({ code: 'not_found' }, { status: 404 })
    }
    assert.equal(init.headers.get('If-Match'), '"4"')
    assert.deepEqual(JSON.parse(init.body), body)
    return Response.json({ evidenceId: 'E2' })
  })
  assert.deepEqual(paths, ['/v1/facilities/F1/command-receipt', '/v1/facilities/F1/cases/D/evidence'])
  assert.equal(result.evidenceId, 'E2')
})

test('a denied receipt does not trigger a second evidence write', async () => {
  const { recoverFunding, RequestError } = await import('../src/api.ts')
  let calls = 0
  await assert.rejects(recoverFunding(session, 'D', '"4"', 'verify-D-9', body, async () => {
    calls++
    return Response.json({ code: 'forbidden' }, { status: 403 })
  }), (error) => error instanceof RequestError && error.status === 403)
  assert.equal(calls, 1)
})

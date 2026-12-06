import assert from 'node:assert/strict'
import test from 'node:test'

test('upload sends the original manifest and roster bytes as multipart with one command key', async () => {
  const { uploadList } = await import('../src/api.ts')
  const manifest = new File(['{"rowCount":1}\n'], 'manifest.json')
  const roster = new File(['id\r\n7\r\n'], 'roster.csv')
  const session = { facilityId: 'F1', csrfToken: 'test-token' }

  const result = await uploadList(session, 'same-key', manifest, roster, async (url, init) => {
    assert.equal(url, '/v1/facilities/F1/imports')
    assert.equal(init.method, 'POST')
    assert.equal(init.headers.get('Idempotency-Key'), 'same-key')
    assert.equal(init.headers.get('X-CSRF-Token'), 'test-token')
    assert.equal(init.headers.has('Content-Type'), false)
    assert.equal(await init.body.get('manifest').text(), '{"rowCount":1}\n')
    assert.equal(init.body.get('manifest').type, 'application/json')
    assert.equal(await init.body.get('roster').text(), 'id\r\n7\r\n')
    return Response.json({ importId: 'I8' }, { status: 202 })
  })
  assert.equal(result.importId, 'I8')
})

test('a received import is recovered by operation and original key', async () => {
  const { commandReceipt } = await import('../src/api.ts')
  const result = await commandReceipt({ facilityId: 'F1' }, 'import_list', 'original', async (url, init) => {
    assert.equal(url, '/v1/facilities/F1/command-receipt')
    assert.equal(init.headers.get('Command-Operation'), 'import_list')
    assert.equal(init.headers.get('Idempotency-Key'), 'original')
    return Response.json({ importId: 'I8' })
  })
  assert.equal(result.importId, 'I8')
})

test('unpublished, published empty and a populated list with no tasks remain distinct', async () => {
  const { publicationLabel } = await import('../src/presentation.ts')
  assert.equal(publicationLabel(null, null), 'No list published')
  assert.equal(publicationLabel(9, 0), 'Published list has no rows')
  assert.equal(publicationLabel(9, null), 'Revision 9')
  assert.equal(publicationLabel(9, 1), 'Revision 9')
})

test('the staff worklist shows the facility date and time across midnight', async () => {
  const { dateTime } = await import('../src/presentation.ts')
  assert.match(dateTime('2027-01-10T23:30:00Z','Africa/Johannesburg'), /Mon, 11 Jan 2027, 01:30/)
  assert.match(dateTime('2027-01-11','America/New_York'), /^Mon, 11 Jan 2027$/)
})

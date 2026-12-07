import assert from 'node:assert/strict';
import test from 'node:test';

const transport = async () => import('../src/data/http.ts');

test('uses an encoded same-origin facility path and query parameters', async () => {
  const { workspaceTransport } = await transport();
  const api = workspaceTransport({ facilityId: 'F 1', csrfToken: 'csrf' }, () => {}, async (path, init) => {
    assert.equal(path, '/v1/facilities/F%201/cases/opaque%2Fid?openingId=Q%2B%40');
    assert.equal(init.cache, 'no-store');
    return Response.json({ caseId: 'opaque/id' });
  });
  assert.deepEqual(await api.get('/cases/{case}', { path: { case: 'opaque/id' }, query: { openingId: 'Q+@' } }), { caseId: 'opaque/id' });
});

test('a lost response retries the exact versioned mutation', async () => {
  const { workspaceTransport } = await transport();
  const requests = [];
  const api = workspaceTransport({ facilityId: 'one', csrfToken: 'csrf' }, () => {}, async (path, init) => {
    requests.push({ path, init });
    if (requests.length === 1) throw new TypeError('Dropped response');
    return Response.json({ caseVersion: 4 });
  });
  await api.post('/tasks/{task}/actions', { path: { task: 'A' }, body: { action: 'resolve', reason: 'reviewed' }, version: 3, key: 'saved-key' });
  assert.deepEqual(requests.map(({ path }) => path), ['/v1/facilities/one/tasks/A/actions', '/v1/facilities/one/tasks/A/actions']);
  assert.equal(requests[0].init.headers.get('If-Match'), '"3"');
  assert.equal(requests[0].init.headers.get('X-CSRF-Token'), 'csrf');
  assert.equal(requests[0].init.headers.get('Idempotency-Key'), 'saved-key');
  assert.equal(requests[0].init.body, '{"action":"resolve","reason":"reviewed"}');
  assert.deepEqual(requests[0].init, requests[1].init);
});

test('leaves the fetch multipart boundary intact and recovers by the import receipt key', async () => {
  const { workspaceTransport } = await transport();
  const body = new FormData();
  body.append('manifest', new Blob(['{}']), 'manifest.json');
  body.append('roster', new Blob(['a,b']), 'roster.csv');
  const api = workspaceTransport({ facilityId: 'one', csrfToken: 'csrf' }, () => {}, async (path, init) => {
    const headers = new Headers(init.headers);
    assert.equal(headers.get('Idempotency-Key'), 'upload-key');
    if (path.endsWith('command-receipt')) {
      assert.equal(headers.get('Command-Operation'), 'import_list');
      return Response.json({ importId: 'uploaded' });
    }
    assert.equal(init.body, body);
    assert.equal(init.headers.has('Content-Type'), false);
    return Response.json({ importId: 'uploaded' }, { status: 202 });
  });
  assert.equal((await api.post('/imports', { body, key: 'upload-key' })).importId, 'uploaded');
  assert.equal((await api.receipt('import_list', 'upload-key')).importId, 'uploaded');
});

test('HTTP failures do not replay and a 401 expires the workspace', async () => {
  const { workspaceTransport, ApiError } = await transport();
  let requests = 0;
  let expiries = 0;
  const api = workspaceTransport({ facilityId: 'one', csrfToken: 'csrf' }, () => { expiries++; }, async () => {
    requests++;
    return Response.json({ code: 'sign_in_required' }, { status: 401 });
  });
  await assert.rejects(api.post('/tasks/{task}/actions', { path: { task: 'A' }, body: { action: 'resolve', reason: 'reviewed' }, version: 3 }),
    (error) => error instanceof ApiError && error.status === 401);
  assert.equal(requests, 1);
  assert.equal(expiries, 1);
});

test('preserves the sign-in link and an authorized business refusal', async () => {
  const { workspaceTransport, ApiError } = await transport();
  let status = 401;
  let problem = { code: 'sign_in_required', signInUrl: '/auth/login' };
  const api = workspaceTransport({ facilityId: 'one', csrfToken: 'csrf' }, () => {}, async () =>
    Response.json(problem, { status }));
  await assert.rejects(api.get('/workspace'), (error) => error instanceof ApiError
    && error.problem.signInUrl === '/auth/login' && error.message === 'Your session has ended. Sign in again.');
  status = 422;
  problem = { code: 'funding_on_hold', reason: 'Confirm the revised scheme approval.', owner: null };
  await assert.rejects(api.get('/workspace'), (error) => error instanceof ApiError
    && error.problem.owner === null && error.message === 'Confirm the revised scheme approval.');
  problem.owner = 'Funding team';
  await assert.rejects(api.get('/workspace'), (error) => error instanceof ApiError
    && error.message === 'Confirm the revised scheme approval. (owner: Funding team)');
});

test('a malformed or upstream response still produces an HTTP error', async () => {
  const { workspaceTransport, ApiError } = await transport();
  for (const failure of [
    () => Response.json(null, { status: 502 }),
    () => Response.json({ code: 17, reason: {}, owner: true }, { status: 502 }),
    () => new Response('Bad gateway', { status: 502 }),
  ]) {
    const api = workspaceTransport({ facilityId: 'one', csrfToken: 'csrf' }, () => {}, async () => failure());
    await assert.rejects(api.get('/workspace'), (error) => error instanceof ApiError
      && error.status === 502 && error.message === 'Request failed (502)');
  }
});

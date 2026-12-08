import type { WorkspaceAPI } from '../src/data/api';
import type { ApiResult } from '../src/data/http';

export async function checkWorkspaceContract(api: WorkspaceAPI) {
  const result: ApiResult<'get', '/cases/{case}'> = await api.get('/cases/{case}', {
    path: { case: 'case-id' }, query: { openingId: 'opening-id' },
  });
  void result.caseVersion;
  // @ts-expect-error UI callers cannot choose a success shape unrelated to the method and path.
  void result.unrelatedField;
  // @ts-expect-error GET cannot invoke a command route.
  await api.get('/tasks/{task}/actions', { path: { task: 'task-id' } });
  // @ts-expect-error POST cannot invoke a read-only route.
  await api.post('/workspace', { body: {} });
  // @ts-expect-error A call must supply the named route parameter.
  await api.get('/cases/{case}');
  // @ts-expect-error A call cannot override its session's facility.
  await api.get('/cases/{case}', { path: { case: 'case-id', facility: 'another-facility' } });
  // @ts-expect-error The query key is openingId.
  await api.get('/cases/{case}', { path: { case: 'case-id' }, query: { opening: 'opening-id' } });
  // @ts-expect-error The command requires a current version.
  await api.post('/tasks/{task}/actions', { path: { task: 'task-id' }, body: { action: 'resolve', reason: 'Reviewed' } });
  // @ts-expect-error The command requires a reason.
  await api.post('/tasks/{task}/actions', { path: { task: 'task-id' }, version: 2, body: { action: 'resolve' } });
  // @ts-expect-error Receipt reads require an operation and a command key.
  await api.get('/command-receipt');
  // @ts-expect-error List import uses multipart FormData.
  await api.post('/imports', { body: {} });
}

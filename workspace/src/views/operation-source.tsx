import { useEffect, useState } from 'react';
import type { ImportStatus, SourceIssue, SourceSummary } from '../data/operations';
import { useStore } from '../data/store';
import { Link, navigate, useSearch } from '../router';
import { Btn, Card, Empty, Field, Icon, Modal, Notice, PageHead, Section } from '../ui/ui';
import { field, OperationForm, Referenced, sentence, words } from './operation-ui';

export function LiveExceptions() {
  const { api, state } = useStore();
  const queues = state.operations?.sourceIssues;
  const rows = queues?.flatMap(({ source, issues }) => issues.map((issue) => ({ source, issue })));
  const [selected, select] = useState<{ source: SourceSummary; issue: SourceIssue }>();
  return <>
    <PageHead title="Import exceptions" sub="Review unresolved issues assigned to you by the source owner." />
    {rows === undefined || !queues?.length ? <Empty title="No source review queue is available for this account" /> :
      !rows.length ? <Empty title="No unresolved source issues assigned to you" /> : <div className="rows">
        {rows.map(({ source, issue }) => <div className="row exc" key={issue.issueId}>
          <span className="row-icon is-warn"><Icon name="alert" size={14} /></span>
          <span className="row-main"><strong>{sentence(issue.reason)}</strong>
            <small>{source.sourceRef}{issue.record ? ` · record ${issue.record}` : ''}{issue.field ? ` · ${issue.field}` : ''}</small>
          </span>
          {issue.importId && api?.session.roles.includes('clerk') && <Link to={`/clerk/lists/import?id=${issue.importId}`} className="link">View import</Link>}
          <Btn size="sm" onClick={() => select({ source, issue })}>Review</Btn>
        </div>)}
      </div>}
    <Modal open={!!selected} title="Review source issue" onClose={() => select(undefined)}>
      {selected && <IssueAction key={selected.issue.issueId} onCancel={() => select(undefined)} onSave={async (values) => {
        await api!.post(`/sources/${selected.source.sourceId}/issues/${selected.issue.issueId}/actions`, {
          action: field(values, 'action'), sourceRef: field(values, 'sourceRef'),
          ownerStaffId: field(values, 'ownerStaffId') || undefined,
        }, selected.issue.version);
        select(undefined);
        api!.refresh();
      }} />}
    </Modal>
  </>;
}

function IssueAction({ onSave, onCancel }: { onSave: (values: FormData) => Promise<void>; onCancel: () => void }) {
  const [action, setAction] = useState('reconcile');
  return <OperationForm label="Save source issue action" onCancel={onCancel} onSubmit={onSave}>
    <Field label="Action"><select name="action" value={action} onChange={(event) => setAction(event.target.value)}>
      <option value="reconcile">Reconcile against the corrected source</option><option value="handover">Hand over to an authorised reviewer</option>
    </select></Field>
    {action === 'handover' && <Referenced label="New owner staff ID" name="ownerStaffId" />}
    <Referenced label="Source reference" name="sourceRef" />
  </OperationForm>;
}

export function LiveImportList() {
  const { api } = useStore();
  const importId = useSearch().get('id');
  const [pending, setPending] = useState<{ body: FormData; key: string }>();
  const [status, setStatus] = useState<ImportStatus>();
  const [error, setError] = useState('');
  const [refresh, refreshStatus] = useState(0);
  const [sending, setSending] = useState(false);

  useEffect(() => {
    if (!api || !importId) return;
    let active = true;
    let timer: number | undefined;
    async function read() {
      try {
        const result = await api!.get<ImportStatus>(`/imports/${encodeURIComponent(importId!)}`);
        if (!active) return;
        setStatus(result);
        setError('');
        if (result.state === 'received') timer = window.setTimeout(() => void read(), 1000);
      } catch (failure) {
        if (active) setError(failure instanceof Error ? failure.message : 'Import status unavailable.');
      }
    }
    void read();
    return () => { active = false; window.clearTimeout(timer); };
  }, [api, importId, refresh]);

  async function upload(values: FormData) {
    const command = pending ?? { body: values, key: crypto.randomUUID() };
    setSending(true);
    try {
      setPending(command);
      const result = await api!.post<{ importId: string }>('/imports', command.body, undefined, command.key);
      setPending(undefined);
      navigate(`/clerk/lists/import?id=${result.importId}`);
    } catch (failure) {
      if (!(failure instanceof TypeError) && ((failure as { status?: number })?.status ?? 500) < 500) setPending(undefined);
      throw failure;
    } finally {
      setSending(false);
    }
  }

  const result = status?.importId === importId ? status : undefined;
  return <>
    <PageHead back={{ to: '/clerk/lists', label: 'Theatre lists' }} title="Import a theatre list"
      sub="Choose the JSON manifest and CSV roster from the same published hospital export." />
    {api?.session.canImport && <Card>
      <OperationForm key={importId ?? 'new'} label={pending ? 'Recover upload receipt' : 'Upload list'} onSubmit={upload}>
        <Field label="Manifest (JSON)"><input name="manifest" type="file" accept=".json,application/json" required disabled={!!pending || sending} /></Field>
        <Field label="Roster (CSV)"><input name="roster" type="file" accept=".csv,text/csv" required disabled={!!pending || sending} /></Field>
        {pending && !sending && <Notice tone="warn">The upload status is uncertain. Recover its receipt before sending another revision.</Notice>}
      </OperationForm>
    </Card>}
    {!api?.session.canImport && !importId && <Empty title="This account cannot import lists" />}
    {importId && <Section title="Upload status" aside={<Btn size="sm" onClick={() => refreshStatus(refresh + 1)}>Refresh status</Btn>}>
      {error && <Notice tone="risk">{error}</Notice>}
      {!result && !error && <p role="status">Loading upload status…</p>}
      {result && <div aria-live="polite">
        <Notice tone={result.state === 'rejected' ? 'risk' : result.state === 'published' ? 'ok' : 'info'}>
          Revision {result.submittedRevision} · {words(result.state)}
          {result.publishedRevision !== null && <> · Published revision {result.publishedRevision}</>}
        </Notice>
        {result.problem && <p>{sentence(result.problem.code)}{result.problem.record ? ` in record ${result.problem.record}` : ''}{result.problem.field ? `, field ${result.problem.field}` : ''}.</p>}
        <Link to="/clerk/lists" className="link">Open theatre lists</Link>
      </div>}
    </Section>}
  </>;
}

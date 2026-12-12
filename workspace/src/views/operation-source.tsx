import { useEffect, useState } from 'react';
import { ApiError } from '../data/api';
import type { ImportStatus, SourceIssue, SourceSummary } from '../data/operations';
import { useBase } from '../roles';
import { useStore } from '../data/store';
import { Link, navigate, returnLink, useSearch } from '../router';
import { Btn, Card, Empty, Field, Icon, KV, Modal, Notice, PageHead, Pill, Section } from '../ui/ui';
import { field, fieldChoice, ObservedAt, OperationForm, Referenced, sentence, words } from './operation-ui';

type StaffOption = { staffId: string; name: string };
type IdentityLookup = {
  sourceId: string; epochId: string; kind: string; issuer: string; externalKey: string;
  entityId: string; targetId: string | null; revision: number; state: string;
};

export function LiveExceptions() {
  const { api, state } = useStore();
  const base = useBase();
  const target = useSearch().get('source');
  const queues = state.operations?.sourceIssues?.filter(queue => target === null || queue.source.sourceId === target);
  const [receipt, setReceipt] = useState('');
  const rows = queues?.flatMap(({ source, issues }) => issues.map((issue) => ({ source, issue })));
  const [selected, select] = useState<{ source: SourceSummary; issue: SourceIssue }>();
  const [staffList, setStaffList] = useState<StaffOption[]>([]);
  useEffect(() => {
    if (!api) return;
    api.get('/duty').then((d) => setStaffList(d.staff), () => setStaffList([]));
  }, [api]);
  const reviewSources = queues?.map((q) => q.source).filter((s) => s.activeEpochId) ?? [];
  return <>
    <PageHead title="Import exceptions" sub="Review unresolved issues assigned to you by the source owner and manage verified source identity links." />
    {target !== null && <Link className="link" to={base + '/exceptions'}>Show all sources</Link>}
    {receipt && <Notice tone="ok">{receipt}</Notice>}
    {rows === undefined || !queues?.length ? <Empty icon="search" title={target !== null ? 'This source is no longer available for review' : 'No source review queue is available for this account'} /> :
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
    {reviewSources.length > 0 && <IdentityLinkPanel key={target} sources={reviewSources} />}
    <Modal open={!!selected} title="Review source issue" onClose={() => select(undefined)}>
      {selected && <IssueAction key={selected.issue.issueId} staffList={staffList.filter((s) => s.staffId !== api?.session.staffId)} onCancel={() => select(undefined)} onSave={async (values) => {
        const ownerStaffId = field(values, 'ownerStaffChoice') || field(values, 'ownerStaffId') || undefined;
        await api!.post('/sources/{source}/issues/{issue}/actions', { path: { source: selected.source.sourceId, issue: selected.issue.issueId }, body: {
          action: fieldChoice(values, 'action', ['reconcile', 'handover']), sourceRef: field(values, 'sourceRef'), ownerStaffId,
        }, version: selected.issue.version });
        const handover = field(values, 'action') === 'handover';
        const owner = staffList.find(person => person.staffId === ownerStaffId);
        setReceipt(`${selected.source.sourceRef} · ${sentence(selected.issue.reason)} · ${handover ? 'Handed over to ' + (owner?.name ?? 'the selected reviewer') : 'Reconciled against the corrected source'}.`);
        select(undefined);
        api!.refresh();
      }} />}
    </Modal>
  </>;
}

function IdentityLinkPanel({ sources }: { sources: SourceSummary[] }) {
  const { api } = useStore();
  const [link, setLink] = useState<IdentityLookup>();
  const [replaced, setReplaced] = useState('');
  return <Section title="Verified identity links" note="Look up an external patient, case or booking identifier and replace it with a verified key.">
    <Card>
      <OperationForm label="Look up identity link" onSubmit={async (values) => {
        const sourceId = field(values, 'sourceId') || sources[0].sourceId;
        const source = sources.find((s) => s.sourceId === sourceId) ?? sources[0];
        const epochId = source.activeEpochId!;
        const kind = fieldChoice(values, 'kind', ['booking', 'case', 'patient']);
        const issuer = field(values, 'issuer');
        const externalKey = field(values, 'externalKey');
        setReplaced('');
        setLink(undefined);
        const result = await api!.post('/sources/{source}/identity-links/lookup', {
          path: { source: source.sourceId }, body: { epochId, kind, issuer, externalKey },
        });
        setLink({ sourceId: source.sourceId, epochId, kind, issuer, externalKey, ...result });
      }}>
        <div className="form-row">
          {sources.length > 1 && <Field label="Source"><select name="sourceId">
            {sources.map((s) => <option key={s.sourceId} value={s.sourceId}>{s.sourceRef} · {s.activeEpochKey}</option>)}
          </select></Field>}
          <Field label="Identity kind"><select name="kind" defaultValue="booking">
            <option value="patient">Patient</option><option value="case">Case</option><option value="booking">Booking</option>
          </select></Field>
          <Field label="Issuer"><input name="issuer" required placeholder="theatre or H1" maxLength={120} /></Field>
          <Field label="External key"><input name="externalKey" required placeholder="B440, C731 or P4" maxLength={120} /></Field>
        </div>
      </OperationForm>
      {replaced && <Notice tone="ok" icon="check">{replaced}</Notice>}
      {link && <div className="stack">
        <KV items={[
          ['Entity ID', <span className="mono">{link.entityId}</span>],
          ['Linked record', <span className="mono">{link.targetId ?? '—'}</span>],
          ['Revision', String(link.revision)],
          ['State', <Pill tone={link.state === 'verified' ? 'ok' : 'plain'}>{words(link.state)}</Pill>],
        ]} />
        {link.state === 'verified' && <OperationForm key={link.entityId + ':' + link.revision} label="Replace identity link" onSubmit={async (values) => {
          const newKey = field(values, 'replacementKey');
          const res = await api!.post('/sources/{source}/identity-links/{entity}/replacements', {
            path: { source: link.sourceId, entity: link.entityId }, version: link.revision,
            body: { epochId: link.epochId, externalKey: newKey, sourceRef: field(values, 'sourceRef'), observedAt: field(values, 'observedAt') },
          });
          setReplaced(`Replaced ${link.externalKey} with ${newKey} (revision ${res.revision}).`);
          setLink({ ...link, externalKey: newKey, entityId: res.entityId, targetId: res.targetId, revision: res.revision, state: res.state });
          api!.refresh();
        }}>
          <div className="form-row">
            <Field label="Replacement external key"><input name="replacementKey" required maxLength={120} /></Field>
            <Referenced label="Verification reference" name="sourceRef" />
          </div>
          <ObservedAt />
        </OperationForm>}
      </div>}
    </Card>
  </Section>;
}

function IssueAction({ staffList, onSave, onCancel }: { staffList: StaffOption[]; onSave: (values: FormData) => Promise<void>; onCancel: () => void }) {
  const [action, setAction] = useState('reconcile');
  return <OperationForm label="Save source issue action" onCancel={onCancel} onSubmit={onSave}>
    <Field label="Action"><select name="action" value={action} onChange={(event) => setAction(event.target.value)}>
      <option value="reconcile">Reconcile against the corrected source</option><option value="handover">Hand over to an authorised reviewer</option>
    </select></Field>
    {action === 'handover' && <>
      {staffList.length > 0 && <Field label="New reviewer"><select name="ownerStaffChoice" defaultValue="">
        <option value="">Choose a staff member or enter ID below</option>
        {staffList.map((s) => <option key={s.staffId} value={s.staffId}>{s.name}</option>)}
      </select></Field>}
      <Field label="New owner staff ID"><input name="ownerStaffId" required={!staffList.length} maxLength={512} /></Field>
    </>}
    <Referenced label="Source reference" name="sourceRef" />
  </OperationForm>;
}

export function LiveImportList() {
  const { api, state } = useStore();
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
    let refreshedPublished = false;
    async function read() {
      try {
        const result = await api!.get('/imports/{import}', { path: { import: importId! } });
        if (!active) return;
        setStatus(result);
        setError('');
        if (result.state === 'received') {
          timer = window.setTimeout(() => void read(), 1000);
        } else if (result.state === 'published' && !refreshedPublished) {
          refreshedPublished = true;
          api!.refresh();
        }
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
      if (pending) {
        try {
          const recovered = await api!.receipt('import_list', pending.key);
          setPending(undefined);
          navigate(`/clerk/lists/import?id=${recovered.importId}`);
          return;
        } catch (err) {
          if (!(err instanceof ApiError && err.status === 404)) throw err;
        }
      }
      setPending(command);
      const result = await api!.post('/imports', { body: command.body, key: command.key });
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
  const session = state.sessions.find(item => item.id === result?.sessionUuid);
  return <>
    <PageHead back={returnLink({ '/clerk/lists': 'Theatre lists', '/clerk': 'Back to Today' }) ?? { to: '/clerk/lists', label: 'Theatre lists' }} title="Import a theatre list"
      sub="Choose the JSON manifest and CSV roster from the same published hospital export." />
    {api?.session.canImport && <Card>
      <OperationForm key={importId ?? 'new'} label={pending ? 'Recover upload receipt' : 'Upload list'} onSubmit={upload}>
        <div className="import-pair">
          <Field label="Manifest (JSON)"><input name="manifest" type="file" accept=".json,application/json" required disabled={!!pending || sending} /></Field>
          <Field label="Roster (CSV)"><input name="roster" type="file" accept=".csv,text/csv" required disabled={!!pending || sending} /></Field>
        </div>
        {pending && !sending && <Notice tone="warn">The upload status is uncertain. Recover its receipt before sending another revision.</Notice>}
      </OperationForm>
    </Card>}
    {!api?.session.canImport && !importId && <Empty title="This account cannot import lists" />}
    {importId && <Section title="Upload status" aside={<Btn size="sm" onClick={() => refreshStatus(refresh + 1)}>Refresh status</Btn>}>
      {error && <Notice tone="risk">{error}</Notice>}
      {!result && !error && <p role="status">Loading upload status…</p>}
      {result && <div className="stack" aria-live="polite">
        <Notice tone={result.state === 'rejected' ? 'risk' : result.state === 'published' ? 'ok' : 'info'}>
          <strong>{result.sessionId}</strong> · Revision {result.submittedRevision} · {words(result.state)}
          {result.publishedRevision !== null && result.publishedRevision !== result.submittedRevision && <> · Published revision {result.publishedRevision}</>}
        </Notice>
        {result.problem && <p>{sentence(result.problem.code)}{result.problem.record ? ` in record ${result.problem.record}` : ''}{result.problem.field ? `, field ${result.problem.field}` : ''}.</p>}
        {result.state === 'received' ? <p>Checking the roster. The list has not changed yet.</p> :
          result.state === 'rejected' ? <p>{result.publishedRevision !== null ? `Revision ${result.publishedRevision} remains in use.` : 'No roster was published.'} Correct the source file before uploading a new revision.</p> :
          <p>{result.visibleRows} visible {result.visibleRows === 1 ? 'row' : 'rows'} · {result.releasedRows} cancelled or deferred.
            {!!result.releasedRows && result.publishedRevision === result.submittedRevision &&
              ' The source owner follows up with each displaced patient. A manager must approve staffing before the time can be offered.'}</p>}
        <div className="actions">
          {session ? <Link to={`/clerk/lists?session=${session.id}`} className="link">Open {session.theatre} list</Link>
            : <Link to="/clerk/lists" className="link">Open theatre lists</Link>}
          {api?.session.capabilities.includes('review_source_identity') &&
            <Link to={`/clerk/exceptions?source=${result.sourceId}`} className="link">Review import exceptions</Link>}
          {!!result.releasedRows && api?.session.roles.includes('manager') && api.session.capabilities.includes('record_release_follow_up') &&
            <Link to="/manager/releases" className="link">Review released bookings</Link>}
        </div>
      </div>}
    </Section>}
  </>;
}

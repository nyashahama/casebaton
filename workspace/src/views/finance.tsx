import { useState, type FormEvent, type ReactNode } from 'react';
import type { WorkspaceAPI } from '../data/api';
import {
  caseOutcomePath, formatPostingAmount, isRecordId, recordCollection, recordFormerSlot, recordSettlement, slotDispositionPath,
  type CaseOutcomes, type Posting, type SlotDispositions,
} from '../data/finance';
import { Btn, Card, Empty, Field, Icon, Modal, Notice, PageHead, Pill, Section, Segmented, Stats } from '../ui/ui';

function message(error: unknown) {
  return error instanceof Error ? error.message : 'The staff service could not complete the request.';
}

function formValue(form: FormData, field: string) {
  return String(form.get(field) ?? '').trim();
}

function RecordLookup<T>({
  label, get, children,
}: {
  label: string;
  get: (id: string) => Promise<T>;
  children: (record: T, replace: (record: T) => void, refresh: () => Promise<T>) => ReactNode;
}) {
  const [id, setId] = useState('');
  const [record, setRecord] = useState<T | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function lookup(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setRecord(null);
    setLoading(true);
    setError('');
    try {
      setRecord(await get(id));
    } catch (error) {
      setError(message(error));
    } finally {
      setLoading(false);
    }
  }

  return (
    <>
      <Card>
        <form className="form-row" onSubmit={(event) => void lookup(event)}>
          <Field label={label}><input className="num" value={id} onChange={(event) => {
            setId(event.target.value);
            setRecord(null);
            setError('');
          }} disabled={loading} /></Field>
          <div className="field"><Btn type="submit" variant="primary" disabled={loading || !isRecordId(id)}>{loading ? 'Loading…' : 'Look up'}</Btn></div>
        </form>
      </Card>
      {error && <Notice tone="risk">{error}</Notice>}
      {record && children(record, setRecord, () => get(id))}
    </>
  );
}

function EvidenceDialog({ title, label, children, submit, refresh, onClose, onStale }: {
  title: string;
  label: string;
  children: ReactNode;
  submit: (data: FormData) => Promise<unknown>;
  refresh: () => Promise<void>;
  onClose: () => void;
  onStale: () => void;
}) {
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const close = () => {
    if (saving || saved) onStale();
    else onClose();
  };

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving || saved) return;
    setSaving(true);
    setError('');
    try {
      await submit(new FormData(event.currentTarget));
      setSaved(true);
    } catch (error) {
      setError(message(error));
      setSaving(false);
      return;
    }
    try {
      await refresh();
    } catch {
      setError('Saved, but the current record could not be loaded. Look it up again before recording another update.');
      setSaving(false);
      return;
    }
    onClose();
  }

  return (
    <Modal open onClose={close} title={title}>
      <form className="form-row" onSubmit={(event) => void save(event)}>
        {children}
        <Field label="Source observation ID" hint="Use the ID of the recorded hospital evidence."><input name="observation" className="num" required /></Field>
        {error && <Notice tone="risk">{error}</Notice>}
        <div className="field"><Btn type="submit" variant="primary" disabled={saving || saved}>{saving ? 'Saving…' : label}</Btn></div>
      </form>
    </Modal>
  );
}

export function LiveReconciliation({ api }: { api: WorkspaceAPI }) {
  return (
    <>
      <PageHead title="Reconciliation" sub="Review ledger postings for a case within your reconciliation assignment." />
      <RecordLookup label="CaseBaton case ID" get={(id) => api.get<CaseOutcomes>(caseOutcomePath(id))}>
        {(record, replace, refresh) => <CaseLedger api={api} record={record} refresh={async () => replace(await refresh())} />}
      </RecordLookup>
    </>
  );
}

function CaseLedger({ api, record, refresh }: { api: WorkspaceAPI; record: CaseOutcomes; refresh: () => Promise<void> }) {
  const [dialog, setDialog] = useState<null | 'collection' | Posting>(null);
  const [filter, setFilter] = useState<'open' | 'all'>('all');
  const [stale, setStale] = useState(false);
  const finance = record.finance;
  const isOutstanding = (posting: Posting) => posting.kind === 'collection' && !posting.settledOn;
  const rows = finance?.filter((posting) => filter === 'all' || isOutstanding(posting));
  if (stale) return <Notice tone="warn">Look up this case again to view the saved update.</Notice>;
  return (
    <>
      {record.register && <Section title="Theatre register">
        {record.register.length === 0 ? <Empty title="No register outcomes recorded" /> : (
          <div className="rows">{record.register.map((entry) => (
            <div className="row" key={entry.registerRevisionId}>
              <span className="row-main"><strong className="num">{entry.operationRef}</strong><small>{new Date(entry.happenedAt).toLocaleDateString()}</small></span>
              <Pill tone={entry.disposition === 'completed' ? 'ok' : 'plain'}>{labelOf(entry.disposition)}</Pill>
            </div>
          ))}</div>
        )}
      </Section>}
      {finance && <Section title="Ledger postings" aside={<Btn variant="primary" onClick={() => setDialog('collection')}>Record collection</Btn>}>
        <Stats items={[
          { label: 'Awaiting remittance', value: finance.filter(isOutstanding).length, tone: 'info' },
          { label: 'Settled collections', value: finance.filter((posting) => posting.kind === 'collection' && posting.settledOn).length, tone: 'ok' },
        ]} />
        <div className="filters"><Segmented label="Show postings" value={filter} onChange={setFilter} options={[{ value: 'all', label: 'All' }, { value: 'open', label: 'Awaiting remittance' }]} /></div>
        {rows?.length ? <div className="rows">
          {rows.map((posting) => <div key={posting.postingId} className="row">
            <span className="row-main">
              <strong className="num">{posting.postingRef}</strong>
              <small>{labelOf(posting.kind)} · {formatPostingAmount(posting)}</small>
              <small>Posted on {posting.postedOn}</small>
              {posting.settledOn && <small>Settled on {posting.settledOn}</small>}
            </span>
            {isOutstanding(posting) && <Btn size="sm" onClick={() => setDialog(posting)}>Record settlement</Btn>}
          </div>)}
        </div> : <Empty title="No matching ledger postings" />}
      </Section>}
      {dialog && <EvidenceDialog
        title={dialog === 'collection' ? 'Record a ledger collection' : `Record settlement for ${dialog.postingRef}`}
        label={dialog === 'collection' ? 'Record collection' : 'Record settlement'}
        onClose={() => setDialog(null)} onStale={() => setStale(true)} refresh={refresh}
        submit={(form) => dialog === 'collection'
          ? recordCollection(api, record, {
            postingRef: formValue(form, 'reference'), amount: formValue(form, 'amount'), currency: 'ZAR',
            postedOn: formValue(form, 'date'), sourceObservationId: formValue(form, 'observation'),
          })
          : recordSettlement(api, record, {
            postingId: dialog.postingId, settledOn: formValue(form, 'date'), sourceObservationId: formValue(form, 'observation'),
          })}
      >
        {dialog === 'collection' && <>
          <Field label="Ledger reference"><input name="reference" required /></Field>
          <Field label="Amount (ZAR)" hint="Use a decimal point for cents."><input name="amount" inputMode="decimal" required /></Field>
        </>}
        <Field label={dialog === 'collection' ? 'Posting date' : 'Settlement date'}><input name="date" type="date" required /></Field>
      </EvidenceDialog>}
    </>
  );
}

const dispositions = {
  unresolved: 'Unresolved',
  staffed_opening: 'Staffed opening',
  completed: 'Completed',
  idle: 'Unused',
  closed: 'Removed from staffed capacity',
  censored: 'Censored',
};

export function labelOf(value: string) {
  return value.replace(/_/g, ' ').replace(/^./, (initial) => initial.toUpperCase());
}

export function LiveFormerSlots({ api }: { api: WorkspaceAPI }) {
  return (
    <>
      <PageHead title="Former slots" sub="Review the former slot of a booking move and record its outcome using hospital evidence." />
      <RecordLookup label="CaseBaton move ID" get={(id) => api.get<SlotDispositions>(slotDispositionPath(id))}>
        {(record, replace, refresh) => <FormerSlotReview api={api} record={record} refresh={async () => replace(await refresh())} />}
      </RecordLookup>
    </>
  );
}

function FormerSlotReview({ api, record, refresh }: { api: WorkspaceAPI; record: SlotDispositions; refresh: () => Promise<void> }) {
  const [edit, setEdit] = useState(false);
  const [stale, setStale] = useState(false);
  const former = record.items.find((item) => item.endpointKind === 'origin');
  const [disposition, setDisposition] = useState('unresolved');
  if (stale) return <Notice tone="warn">Look up this move again to view the saved update.</Notice>;
  return (
    <>
      <Section title="Former slot">
        <div className="rows"><div className="row">
          <span className="row-icon"><Icon name="calendar" size={14} /></span>
          <span className="row-main"><strong>{former ? dispositions[former.disposition as keyof typeof dispositions] ?? labelOf(former.disposition) : 'No outcome recorded'}</strong>{former && <small>Revision {former.revision}</small>}</span>
          <Btn size="sm" onClick={() => { setDisposition(former?.disposition ?? 'unresolved'); setEdit(true); }}>{former ? 'Revise outcome' : 'Record outcome'}</Btn>
        </div></div>
      </Section>
      {edit && <EvidenceDialog title="Record former slot outcome" label="Save outcome" onClose={() => setEdit(false)} onStale={() => setStale(true)} refresh={refresh}
        submit={(form) => recordFormerSlot(api, record, {
          disposition, sourceObservationId: formValue(form, 'observation'),
          ...(disposition === 'staffed_opening' && { successorOpeningId: formValue(form, 'opening') }),
          ...(disposition === 'completed' && { registerRevisionId: formValue(form, 'register') }),
        })}
      >
        <Field label="Outcome">
          <select value={disposition} onChange={(event) => setDisposition(event.target.value)}>
            {Object.entries(dispositions).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </Field>
        {disposition === 'staffed_opening' && <Field label="Successor opening ID"><input name="opening" required className="num" /></Field>}
        {disposition === 'completed' && <Field label="Register revision ID"><input name="register" required className="num" /></Field>}
      </EvidenceDialog>}
    </>
  );
}

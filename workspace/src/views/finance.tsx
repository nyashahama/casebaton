import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import type { ApiBody, ApiResult, WorkspaceAPI } from '../data/api';
import {
  awaitsRemittance, caseOutcomeParams, formatPostingAmount, isRecordId, postingAmountInput, recordFinancePosting, recordFormerSlot, recordReversal,
  recordSettlement, remainingPostingMinor, slotDispositionParams, type CaseOutcomes, type FinancePostingKind, type Posting, type SlotDispositions,
} from '../data/finance';
import { Btn, Card, Empty, Field, Icon, Modal, Notice, PageHead, Pill, Section, Segmented, Stats, TableWrap } from '../ui/ui';
import { dateTime, ObservedAt } from './operation-ui';

function message(error: unknown) {
  return error instanceof Error ? error.message : 'The staff service could not complete the request.';
}

function formValue(form: FormData, field: string) {
  return String(form.get(field) ?? '').trim();
}

function RecordLookup<T>({
  label, get, children, selected,
}: {
  label: string;
  get: (id: string) => Promise<T>;
  children: (record: T, replace: (record: T) => void, refresh: () => Promise<T>) => ReactNode;
  /** An ID chosen from the queue. Choosing one looks it up at once. */
  selected?: string;
}) {
  const [id, setId] = useState(selected ?? '');
  const [record, setRecord] = useState<T | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function load(value: string) {
    setRecord(null);
    setLoading(true);
    setError('');
    try {
      setRecord(await get(value));
    } catch (error) {
      setError(message(error));
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    if (!selected) return;
    setId(selected);
    void load(selected);
  }, [selected]);

  async function lookup(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await load(id);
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

// Record what was checked in the ledger or register, then use that observation for the command.
export async function recordWitness(api: WorkspaceAPI, sourceId: string, kind: 'register' | 'finance' | 'slot', form: FormData) {
  const result = await api.post('/sources/{source}/outcome-observations', { path: { source: sourceId }, body: {
    kind, reference: formValue(form, 'reference'), observedAt: formValue(form, 'observedAt'),
  } });
  return result.sourceObservationId;
}

type SourceOption = { sourceId: string; sourceRef: string };

/** The sources this account may record outcome evidence against. */
export function useWitnessSources(api: WorkspaceAPI) {
  const [sources, setSources] = useState<SourceOption[]>();
  useEffect(() => {
    api.get('/sources').then((value) => setSources(value.items), () => setSources([]));
  }, [api]);
  return sources;
}

/** Source, reference and check time for the evidence behind a command. */
export function WitnessFields({ sources, what }: { sources: SourceOption[]; what: string }) {
  return <>
    {sources.length > 1 && <Field label="Source"><select name="sourceId">{sources.map((s) => <option key={s.sourceId} value={s.sourceId}>{s.sourceRef}</option>)}</select></Field>}
    <Field label={`${what} reference`} hint="The record you checked. Letters, digits and . _ : / + @ = - only.">
      <input name="reference" required maxLength={200} pattern="[A-Za-z0-9][A-Za-z0-9._:/+@=\-]*" />
    </Field>
    <ObservedAt />
  </>;
}

function EvidenceDialog({ title, label, kind, children, submit, refresh, onClose, onStale, api }: {
  title: string;
  label: string;
  kind: 'finance' | 'slot';
  children: ReactNode;
  submit: (data: FormData, sourceObservationId: string) => Promise<unknown>;
  refresh: () => Promise<void>;
  onClose: () => void;
  onStale: () => void;
  api: WorkspaceAPI;
}) {
  const sources = useWitnessSources(api);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const close = () => {
    if (saving || saved) onStale();
    else onClose();
  };

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving || saved || !sources?.length) return;
    setSaving(true);
    setError('');
    const form = new FormData(event.currentTarget);
    try {
      const observation = await recordWitness(api, formValue(form, 'sourceId') || sources[0].sourceId, kind, form);
      await submit(form, observation);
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
        {sources === undefined ? <p role="status">Loading sources…</p> : sources.length === 0
          ? <Notice tone="warn">Your account cannot record evidence against any source.</Notice>
          : <WitnessFields sources={sources} what={kind === 'finance' ? 'Ledger record' : 'Hospital record'} />}
        {error && <Notice tone="risk">{error}</Notice>}
        <div className="field"><Btn type="submit" variant="primary" disabled={saving || saved || !sources?.length}>{saving ? 'Saving…' : label}</Btn></div>
      </form>
    </Modal>
  );
}

type FinanceQueue = ApiResult<'get', '/finance/queue'>;
type FinanceQuery = FinanceQueue['queries'][number];
type SlotItem = FinanceQueue['slots'][number];

function useFinanceQueue(api: WorkspaceAPI) {
  const [queue, setQueue] = useState<FinanceQueue>();
  const [error, setError] = useState('');
  const reload = useCallback(() => {
    api.get('/finance/queue').then((value) => { setQueue(value); setError(''); }, (failure: unknown) => setError(message(failure)));
  }, [api]);
  useEffect(reload, [reload]);
  return { queue, error, reload };
}

/** A case by the hospital's waiting-list reference. The CaseBaton ID is in the tooltip for lookups. */
const CaseRef = ({ id, caseRef }: { id: string; caseRef: string }) => <span className="num" title={`CaseBaton case ${id}`}>{caseRef}</span>;
const amount = (minor: number, currency: string | null) => currency
  ? new Intl.NumberFormat('en-ZA', { style: 'currency', currency }).format(minor / 100) : '—';

export function LiveReconciliation({ api }: { api: WorkspaceAPI }) {
  const { queue, error, reload } = useFinanceQueue(api);
  const [selected, select] = useState<string>();
  const [filter, setFilter] = useState<'open' | 'all'>('open');
  const zone = api.session.timeZone;
  const rows = queue?.register.filter((item) => filter === 'all' || item.collections === 0 || item.settled < item.collections || item.openQueries > 0) ?? [];
  return (
    <>
      <PageHead title="Reconciliation" sub="Register outcomes and their ledger postings. Choose a case to record a collection or settlement." />
      {error && <Notice tone="risk">{error}</Notice>}
      {queue && <>
        <Stats items={[
          { label: 'Outcomes without a collection', value: queue.register.filter((r) => r.collections === 0).length, tone: 'warn' },
          { label: 'Awaiting remittance', value: queue.register.filter((r) => r.collections > r.settled).length, tone: 'info' },
          { label: 'Open queries', value: queue.queries.filter((q) => !q.answeredAt).length },
        ]} />
        <Section title="Register outcomes" aside={<Segmented label="Show" value={filter} onChange={setFilter} options={[{ value: 'open', label: 'Needs work' }, { value: 'all', label: 'All' }]} />}>
          {rows.length === 0 ? <Empty title={queue.register.length ? 'Every outcome is reconciled' : 'No register outcomes yet'} /> : (
            <TableWrap><table className="table">
              <thead><tr><th>Operation</th><th>Waiting-list ref</th><th>Linked</th><th>Collections</th><th>Collected</th><th /></tr></thead>
              <tbody>{rows.map((item) => (
                <tr key={item.caseId} className={selected === item.caseId ? 'is-selected' : ''}>
                  <td className="num"><strong>{item.operationRef}</strong></td>
                  <td className="muted"><CaseRef id={item.caseId} caseRef={item.caseRef} /></td>
                  <td className="muted small">{dateTime(item.linkedAt, zone)}</td>
                  <td>{item.collections === 0 ? <Pill tone="warn">None</Pill> : <Pill tone={item.settled === item.collections ? 'ok' : 'info'}>{item.settled} of {item.collections} settled</Pill>}
                    {item.openQueries > 0 && <Pill tone="warn">{item.openQueries} query</Pill>}</td>
                  <td className="num">{amount(item.collectedMinor, item.currency)}</td>
                  <td className="cell-actions"><Btn size="sm" onClick={() => select(item.caseId)}>Open</Btn></td>
                </tr>
              ))}</tbody>
            </table></TableWrap>
          )}
        </Section>
      </>}
      <Section title="Case ledger" note="Or enter a case ID from another system">
        <RecordLookup selected={selected} label="CaseBaton case ID" get={(id) => api.get('/cases/{case}/outcomes', { path: caseOutcomeParams(id) })}>
          {(record, replace, refresh) => <>
            <CaseLedger api={api} record={record} refresh={async () => { replace(await refresh()); reload(); }} />
            {queue?.canQuery && <RaiseQuery api={api} caseId={record.caseId} onSaved={reload} />}
          </>}
        </RecordLookup>
      </Section>
      {queue?.canQuery && <FinanceQueries api={api} queries={queue.queries} onSaved={reload} />}
    </>
  );
}

function RaiseQuery({ api, caseId, onSaved }: { api: WorkspaceAPI; caseId: string; onSaved: () => void }) {
  const [question, setQuestion] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  return (
    <Section title="Raise a finance query" note="Kept with the case until someone records the answer">
      {error && <Notice tone="risk">{error}</Notice>}
      <div className="form-row">
        <Field label="Question"><input value={question} maxLength={1000} onChange={(e) => setQuestion(e.target.value)} placeholder="For example: remittance missing for this episode" /></Field>
        <div className="field"><Btn disabled={saving || !question.trim()} onClick={() => {
          setSaving(true);
          api.post('/finance/queries', { body: { caseId, question: question.trim() } }).then(() => { setQuestion(''); setError(''); onSaved(); },
            (failure: unknown) => setError(message(failure))).finally(() => setSaving(false));
        }}>Raise query</Btn></div>
      </div>
    </Section>
  );
}

function FinanceQueries({ api, queries, onSaved }: { api: WorkspaceAPI; queries: FinanceQuery[]; onSaved: () => void }) {
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const zone = api.session.timeZone;
  return (
    <Section title="Finance queries" note="Open first, then those answered in the last 14 days">
      {error && <Notice tone="risk">{error}</Notice>}
      {queries.length === 0 ? <Empty title="No finance queries" /> : <div className="rows">{queries.map((q) => (
        <div key={q.id} className="row query-row">
          <span className="row-main">
            <strong>{q.question}</strong>
            <small>Case <CaseRef id={q.caseId} caseRef={q.caseRef} /> · {q.raisedBy}, {dateTime(q.raisedAt, zone)}</small>
            {q.answer && <small>Answered by {q.answeredBy}: {q.answer}</small>}
          </span>
          {!q.answeredAt ? <span className="duty-edit">
            <input aria-label="Answer" value={answers[q.id] ?? ''} maxLength={1000} onChange={(e) => setAnswers({ ...answers, [q.id]: e.target.value })} placeholder="Answer or resolution" />
            <Btn size="sm" disabled={!answers[q.id]?.trim()} onClick={() => {
              api.post('/finance/queries/{query}/answers', { path: { query: q.id }, body: { answer: answers[q.id].trim() } }).then(() => { setError(''); onSaved(); },
                (failure: unknown) => setError(message(failure)));
            }}>Close query</Btn>
          </span> : <Pill tone="ok">Answered</Pill>}
        </div>
      ))}</div>}
    </Section>
  );
}

type LedgerDialog =
  | null
  | { mode: 'posting'; kind: FinancePostingKind }
  | { mode: 'settlement'; posting: Posting }
  | { mode: 'reversal'; posting: Posting };

const postingKinds: { value: FinancePostingKind; label: string }[] = [
  { value: 'collection', label: 'Collection' },
  { value: 'lens', label: 'Lens' },
  { value: 'consumables', label: 'Consumables' },
  { value: 'staffing', label: 'Staffing' },
  { value: 'overtime', label: 'Overtime' },
  { value: 'coordination', label: 'Coordination' },
  { value: 'service', label: 'Service' },
];

function CaseLedger({ api, record, refresh }: { api: WorkspaceAPI; record: CaseOutcomes; refresh: () => Promise<void> }) {
  const [dialog, setDialog] = useState<LedgerDialog>(null);
  const [filter, setFilter] = useState<'open' | 'all'>('all');
  const [stale, setStale] = useState(false);
  const finance = record.finance;
  const isOutstanding = (posting: Posting) => awaitsRemittance(posting, finance ?? []);
  const remaining = (posting: Posting) => remainingPostingMinor(posting, finance ?? []);
  const rows = finance?.filter((posting) => filter === 'all' || isOutstanding(posting));
  const zone = api.session.timeZone;
  if (stale) return <Notice tone="warn">Look up this case again to view the saved update.</Notice>;
  return (
    <>
      {record.register && <Section title="Theatre register">
        {record.register.length === 0 ? <Empty title="No register outcomes recorded" /> : (
          <div className="rows">{record.register.map((entry) => (
            <div className="row" key={entry.registerRevisionId}>
              <span className="row-main"><strong className="num">{entry.operationRef}</strong><small>{dateTime(entry.happenedAt, zone)}</small></span>
              <Pill tone={entry.disposition === 'completed' ? 'ok' : 'plain'}>{labelOf(entry.disposition)}</Pill>
            </div>
          ))}</div>
        )}
      </Section>}
      {finance && <Section title="Ledger postings" aside={<span className="actions">
        <Btn size="sm" onClick={() => setDialog({ mode: 'posting', kind: 'lens' })}>Record cost</Btn>
        <Btn variant="primary" onClick={() => setDialog({ mode: 'posting', kind: 'collection' })}>Record collection</Btn>
      </span>}>
        <Stats items={[
          { label: 'Awaiting remittance', value: finance.filter(isOutstanding).length, tone: 'info' },
          { label: 'Settled collections', value: finance.filter((posting) => posting.kind === 'collection' && posting.settledOn && remaining(posting) > 0).length, tone: 'ok' },
          { label: 'Reversals', value: finance.filter((posting) => posting.kind === 'reversal').length },
        ]} />
        <div className="filters"><Segmented label="Show postings" value={filter} onChange={setFilter} options={[{ value: 'all', label: 'All' }, { value: 'open', label: 'Awaiting remittance' }]} /></div>
        {rows?.length ? <div className="rows">
          {rows.map((posting) => {
            const balance = remaining(posting);
            const partiallyReversed = balance > 0 && balance < posting.amountMinor;
            return <div key={posting.postingId} className="row">
              <span className="row-main">
                <strong className="num">{posting.postingRef}</strong>
                <small>{labelOf(posting.kind)} · {formatPostingAmount(posting)}</small>
                <small>Posted on {posting.postedOn}</small>
                {posting.settledOn && <small>Settled on {posting.settledOn}</small>}
                {partiallyReversed && <small>{formatPostingAmount({ ...posting, amountMinor: balance })} remaining</small>}
              </span>
              <span className="actions">
                {Number.isSafeInteger(posting.amountMinor) && posting.amountMinor > 0 && balance === 0 && <Pill tone="plain">Reversed</Pill>}
                {partiallyReversed && <Pill tone="plain">Partially reversed</Pill>}
                {isOutstanding(posting) && <Btn size="sm" onClick={() => setDialog({ mode: 'settlement', posting })}>Record settlement</Btn>}
                {balance > 0 && <Btn size="sm" variant="ghost" onClick={() => setDialog({ mode: 'reversal', posting })}>Reverse</Btn>}
              </span>
            </div>;
          })}
        </div> : <Empty title="No matching ledger postings" />}
      </Section>}
      {dialog && <EvidenceDialog api={api} kind="finance"
        title={dialog.mode === 'posting'
          ? (dialog.kind === 'collection' ? 'Record a ledger collection' : 'Record a ledger posting')
          : dialog.mode === 'reversal'
            ? `Reverse posting ${dialog.posting.postingRef}`
            : `Record settlement for ${dialog.posting.postingRef}`}
        label={dialog.mode === 'posting'
          ? (dialog.kind === 'collection' ? 'Record collection' : 'Record posting')
          : dialog.mode === 'reversal' ? 'Record reversal' : 'Record settlement'}
        onClose={() => setDialog(null)} onStale={() => setStale(true)} refresh={refresh}
        submit={(form, observation) => {
          if (dialog.mode === 'settlement') {
            return recordSettlement(api, record, {
              postingId: dialog.posting.postingId, settledOn: formValue(form, 'date'), sourceObservationId: observation,
            });
          }
          const input = {
            sourceObservationId: observation, postingRef: formValue(form, 'postingRef'),
            amount: formValue(form, 'amount'), postedOn: formValue(form, 'date'),
          };
          return dialog.mode === 'reversal'
            ? recordReversal(api, record, { ...input, posting: dialog.posting })
            : recordFinancePosting(api, record, { ...input, kind: dialog.kind === 'collection' ? 'collection'
              : formValue(form, 'postingKind') as FinancePostingKind, currency: 'ZAR' });
        }}
      >
        {dialog.mode === 'posting' && <>
          {dialog.kind !== 'collection' && <Field label="Cost type"><select name="postingKind" defaultValue={dialog.kind}>
            {postingKinds.filter((kind) => kind.value !== 'collection').map((kind) => <option key={kind.value} value={kind.value}>{kind.label}</option>)}
          </select></Field>}
          <Field label="Posting reference"><input name="postingRef" required maxLength={200} /></Field>
          <Field label="Amount (ZAR)" hint="Use a decimal point for cents."><input name="amount" inputMode="decimal" required /></Field>
        </>}
        {dialog.mode === 'reversal' && <>
          <Field label="Reversal posting reference"><input name="postingRef" required maxLength={200} /></Field>
          <Field label={`Amount (${dialog.posting.currency})`}
            hint={`${formatPostingAmount({ ...dialog.posting, amountMinor: remaining(dialog.posting) })} available to reverse.`}>
            <input name="amount" inputMode="decimal" required defaultValue={postingAmountInput({ ...dialog.posting, amountMinor: remaining(dialog.posting) })} />
          </Field>
        </>}
        <Field label={dialog.mode === 'settlement' ? 'Settlement date' : 'Posting date'}><input name="date" type="date" required /></Field>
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
  censored: 'Not followed up (censored)',
};

export function labelOf(value: string) {
  return value.replace(/_/g, ' ').replace(/^./, (initial) => initial.toUpperCase());
}

export function LiveFormerSlots({ api }: { api: WorkspaceAPI }) {
  const { queue, error, reload } = useFinanceQueue(api);
  const [selected, select] = useState<string>();
  const zone = api.session.timeZone;
  const slots = queue?.slots ?? [];
  const open = (item: SlotItem) =>
    (item.hasOriginSlot !== false && (!item.origin || item.origin === 'unresolved')) ||
    (item.hasDestinationSlot !== false && (!item.destination || item.destination === 'unresolved'));
  return (
    <>
      <PageHead title="Former slots" sub="When a patient moves earlier, their former slot needs an outcome backed by hospital evidence." />
      {error && <Notice tone="risk">{error}</Notice>}
      {queue && (queue.canRecordSlots ? <Section title="Completed moves" note={`${slots.filter(open).length} moves with slots needing an outcome`}>
        {slots.length === 0 ? <Empty title="No completed moves yet" /> : <div className="rows">{slots.map((item) => (
          <div key={item.moveId} className={`row ${selected === item.moveId ? 'is-selected' : ''}`}>
            <span className="row-icon"><Icon name="calendar" size={14} /></span>
            <span className="row-main"><strong>Case <CaseRef id={item.caseId} caseRef={item.caseRef} /></strong><small>Move confirmed {dateTime(item.verifiedAt, zone)}</small></span>
            {item.hasOriginSlot === false
              ? <Pill tone="plain">Former slot: waiting list</Pill>
              : <Pill tone={!item.origin || item.origin === 'unresolved' ? 'warn' : 'ok'}>Former slot: {item.origin ? dispositions[item.origin as keyof typeof dispositions] ?? labelOf(item.origin) : 'No outcome'}</Pill>}
            {item.hasDestinationSlot !== false && (
              <Pill tone={!item.destination || item.destination === 'unresolved' ? 'warn' : 'info'}>New slot: {item.destination ? dispositions[item.destination as keyof typeof dispositions] ?? labelOf(item.destination) : 'No outcome'}</Pill>
            )}
            <Btn size="sm" onClick={() => select(item.moveId)}>Open</Btn>
          </div>
        ))}</div>}
      </Section> : <Notice>Your account cannot record former-slot outcomes.</Notice>)}
      <Section title="Former slot" note="Or enter a move ID">
        <RecordLookup selected={selected} label="CaseBaton move ID" get={(id) => api.get('/moves/{move}/slot-dispositions', { path: slotDispositionParams(id) })}>
          {(record, replace, refresh) => <FormerSlotReview api={api} record={record} refresh={async () => { replace(await refresh()); reload(); }} />}
        </RecordLookup>
      </Section>
    </>
  );
}

function slotDisposition(value: string | undefined) {
  return Object.keys(dispositions).find((choice): choice is keyof typeof dispositions => choice === value);
}

function FormerSlotReview({ api, record, refresh }: { api: WorkspaceAPI; record: SlotDispositions; refresh: () => Promise<void> }) {
  const [edit, setEdit] = useState<null | 'origin' | 'destination'>(null);
  const [stale, setStale] = useState(false);
  const [disposition, setDisposition] = useState<ApiBody<'/moves/{move}/slot-dispositions'>['disposition']>('unresolved');
  const zone = api.session.timeZone;
  const activeChoices = edit === 'origin' ? record.choices : record.destinationChoices;
  const openings = activeChoices?.openings ?? [];
  const completions = activeChoices?.completions ?? [];
  if (stale) return <Notice tone="warn">Look up this move again to view the saved update.</Notice>;
  const endpoints = [
    { kind: 'origin', title: 'Former slot (origin)', hasSlot: record.hasOriginSlot, slot: record.choices?.formerSlot },
    { kind: 'destination', title: 'New slot (destination)', hasSlot: record.hasDestinationSlot, slot: record.destinationChoices?.formerSlot },
  ] as const;
  return (
    <>
      <Section title="Move slot dispositions">
        <div className="rows">{endpoints.map(({ kind, title, hasSlot, slot }) => {
          const current = record.items.find((item) => item.endpointKind === kind);
          return <div className="row" key={kind}>
            <span className="row-icon"><Icon name="calendar" size={14} /></span>
            <span className="row-main">
              {hasSlot === false
                ? <strong>{title}: No staffed slot{slot?.waitingListRef ? ' (waiting-list placement)' : ''}</strong>
                : <strong>{title}: {current ? dispositions[current.disposition as keyof typeof dispositions] ?? labelOf(current.disposition) : 'No outcome recorded'}</strong>}
              {slot?.start && <small>{slot.sessionRef} · {dateTime(slot.start, zone)}</small>}
              {slot?.waitingListRef && <small>Waiting list {slot.waitingListRef}</small>}
              {current && <small>Revision {current.revision}</small>}
            </span>
            {hasSlot !== false && <Btn size="sm" onClick={() => { setDisposition(slotDisposition(current?.disposition) ?? 'unresolved'); setEdit(kind); }}>
              {current ? 'Revise outcome' : 'Record outcome'}
            </Btn>}
          </div>;
        })}</div>
      </Section>
      {edit && <EvidenceDialog api={api} kind="slot"
        title={edit === 'origin' ? 'Record former slot outcome' : 'Record destination slot outcome'}
        label="Save outcome" onClose={() => setEdit(null)} onStale={() => setStale(true)} refresh={refresh}
        submit={(form, observation) => recordFormerSlot(api, record, {
          endpointKind: edit,
          disposition, sourceObservationId: observation,
          ...(disposition === 'staffed_opening' && { successorOpeningId: formValue(form, 'opening') }),
          ...(disposition === 'completed' && { registerRevisionId: formValue(form, 'register') }),
        })}
      >
        <Field label="Outcome">
          <select value={disposition} onChange={(event) => {
            const value = slotDisposition(event.target.value);
            if (value) setDisposition(value);
          }}>
            {Object.entries(dispositions).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </Field>
        {disposition === 'staffed_opening' && <Field label="Staffed opening for this time" hint={openings.length ? undefined : 'No staffed opening has been approved for this time yet.'}>
          <select name="opening" required defaultValue={openings.length === 1 ? openings[0].openingId : ''}>
            <option value="" disabled>Choose an opening</option>
            {openings.map((item) => <option key={item.openingId} value={item.openingId}>Approved {dateTime(item.approvedAt, zone)} · {item.state}</option>)}
          </select>
        </Field>}
        {disposition === 'completed' && <Field label="Register completion in this time" hint={completions.length ? undefined : 'No completed operation is recorded in this time yet.'}>
          <select name="register" required defaultValue={completions.length === 1 ? completions[0].registerRevisionId : ''}>
            <option value="" disabled>Choose a completion</option>
            {completions.map((item) => <option key={item.registerRevisionId} value={item.registerRevisionId}>Completed {dateTime(item.happenedAt, zone)}</option>)}
          </select>
        </Field>}
      </EvidenceDialog>}
    </>
  );
}

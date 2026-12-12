import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import type { ApiBody, ApiResult, WorkspaceAPI } from '../data/api';
import {
  awaitsRemittance, caseOutcomeParams, formatPostingAmount, isRecordId, operationSlotOutcomes, postingAmountInput, recordFinancePosting, recordFormerSlot, recordReversal,
  recordSettlement, remainingPostingMinor, slotDispositionParams, type CaseOutcomes, type FinancePostingKind, type Posting, type SlotDispositions,
} from '../data/finance';
import { Btn, Card, Empty, Field, Icon, LinkBtn, Modal, Notice, PageHead, Pill, Section, Segmented, Stats, TableWrap } from '../ui/ui';
import { dateTime, ObservedAt } from './operation-ui';
import { useSearch } from '../router';
import { useStatusFilter } from '../ui/status-filter';
import '../styles/reporting.css';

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
  const [loadedId, setLoadedId] = useState('');
  const [record, setRecord] = useState<T | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const request = useRef(0);
  const [lookupOpen, setLookupOpen] = useState(false);

  async function load(value: string) {
    const current = ++request.current;
    setRecord(null);
    setLoading(true);
    setError('');
    try {
      const result = await get(value);
      if (current === request.current) {
        setLoadedId(value);
        setRecord(result);
        setLookupOpen(false);
      }
    } catch (error) {
      if (current === request.current) {
        setError(message(error));
        setLookupOpen(true);
      }
    } finally {
      if (current === request.current) setLoading(false);
    }
  }
  useEffect(() => {
    if (!selected) return;
    setId(selected);
    void load(selected);
  }, [selected]);

  async function lookup(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!loading && isRecordId(id)) await load(id);
  }

  return (
    <>
      {loading && <p role="status">Loading selected record…</p>}
      <details className="reporting-details reporting-lookup" open={lookupOpen}
        onToggle={(event) => setLookupOpen(event.currentTarget.open)}>
        <summary>Look up by {label}</summary>
        <form className="form-row" onSubmit={(event) => void lookup(event)}>
          <Field label={label}><input className="num" value={id} onChange={(event) => setId(event.target.value)} disabled={loading} /></Field>
          <div className="field"><Btn type="submit" variant="primary" disabled={loading || !isRecordId(id)}>{loading ? 'Loading…' : 'Look up'}</Btn></div>
        </form>
      </details>
      {error && <Notice tone="risk">{error}</Notice>}
      {record && children(record, setRecord, () => get(loadedId))}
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
      <input name="reference" required maxLength={200} pattern="[A-Za-z0-9][A-Za-z0-9._:\/+@=\-]*" />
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
type RegisterItem = FinanceQueue['register'][number];

export function LiveReconciliation({ api }: { api: WorkspaceAPI }) {
  const { queue, error, reload } = useFinanceQueue(api);
  const [selected, select] = useState<RegisterItem>();
  const search = useSearch();
  const linkedCase = search.get('case') ?? '';
  const linkedOperationTime = search.get('operationLinkedAt');
  const initialCase = isRecordId(linkedCase) ? linkedCase : undefined;
  const selectedId = selected?.caseId ?? initialCase;
  const { value: filter, select: setFilter, toggle } = useStatusFilter(queue?.canQuery
    ? ['open', 'all', 'uncollected', 'unsettled', 'queries'] : ['open', 'all', 'uncollected', 'unsettled'], 'open');
  const zone = api.session.timeZone;
  const register = queue?.register ?? [];
  const uncollected = register.filter(item => item.collections === 0);
  const unsettled = register.filter(item => item.settled < item.collections);
  const openQueries = queue?.queries.filter(q => !q.answeredAt) ?? [];
  const rows = filter === 'uncollected' ? uncollected : filter === 'unsettled' ? unsettled : filter === 'all' ? register
    : register.filter(item => item.collections === 0 || item.settled < item.collections || item.openQueries > 0);
  const detail = filter === 'uncollected' || filter === 'unsettled';
  const queriesOnly = queue?.canPost && filter === 'queries';
  const lookup = queue?.canPost && (
    <Section title="Case ledger">
      <RecordLookup key={initialCase} selected={selectedId} label="CaseBaton case ID" get={(id) => api.get('/cases/{case}/outcomes', { path: caseOutcomeParams(id) })}>
        {(record, replace, refresh) => {
          const candidates = queue.register.filter((item) => item.caseId === record.caseId);
          const linkedOperation = candidates.find((item) => item.linkedAt === linkedOperationTime);
          const context = selected?.caseId === record.caseId ? selected : linkedOperation ?? (candidates.length === 1 ? candidates[0] : undefined);
          return <>
            <CaseLedger key={record.caseId} api={api} record={record}
              context={context} caseRef={candidates[0]?.caseRef}
              slots={queue.canRecordSlots ? queue.slots : []}
              refresh={async () => { replace(await refresh()); reload(); }} />
            {queue.canQuery && <RaiseQuery key={record.caseId} api={api} caseId={record.caseId} onSaved={reload} />}
          </>;
        }}
      </RecordLookup>
    </Section>
  );
  return (
    <>
      <PageHead title="Reconciliation" sub="Find operations that need a ledger posting, settlement, or a finance query answered." />
      {error && <Notice tone="risk">{error}</Notice>}
      {selectedId && lookup}
      {queue && <>
        {queue.canPost && <>
          <Stats items={[
            { label: 'Outcomes without a collection', value: uncollected.length, tone: 'warn', ...toggle('uncollected') },
            { label: 'Operations with unsettled collections', value: unsettled.length, tone: 'info', ...toggle('unsettled') },
            ...(queue.canQuery ? [{ label: 'Open queries', value: openQueries.length, tone: 'risk' as const, ...toggle('queries') }] : []),
          ]} />
          {queriesOnly ? <div><Btn size="sm" icon="x" onClick={() => setFilter('open')}>Clear filter</Btn></div>
            : <Section title="Register outcomes" note={`${rows.length} shown`}
              aside={detail ? <Btn size="sm" icon="x" onClick={() => setFilter('open')}>Clear filter</Btn>
                : <Segmented label="Show" value={filter} onChange={setFilter} options={[{ value: 'open', label: 'Needs work' }, { value: 'all', label: 'All' }]} />}>
            {rows.length === 0 ? <Empty title={detail ? 'No outcomes match this filter' : register.length ? 'All queued collections reconciled' : 'No register outcomes yet'}>
              {!detail && register.length > 0 && 'Review reversals in the case ledger and follow moves in Slot outcomes.'}
            </Empty> : (
              <TableWrap><table className="table">
                <thead><tr><th>Operation</th><th>Waiting-list ref</th><th>Register linked</th><th>Collections</th><th>Last posting date</th><th className="r">Actions</th></tr></thead>
                <tbody>{rows.map((item) => (
                  <tr key={`${item.caseId}:${item.operationRef}:${item.linkedAt}`} className={item.caseId === selectedId && (!selected || item.operationRef === selected.operationRef) ? 'is-selected' : ''}>
                    <td className="num"><strong>{item.operationRef}</strong></td>
                    <td className="muted"><CaseRef id={item.caseId} caseRef={item.caseRef} /></td>
                    <td className="muted small">{dateTime(item.linkedAt, zone)}</td>
                    <td>{item.collections === 0 ? <Pill tone="warn">None</Pill> : <Pill tone={item.settled === item.collections ? 'ok' : 'info'}>{item.settled} of {item.collections} settled</Pill>}
                      {item.openQueries > 0 && <Pill tone="warn">{item.openQueries} {item.openQueries === 1 ? 'query' : 'queries'}</Pill>}</td>
                    <td className="num">{item.lastPostedOn?.slice(0, 10) ?? '—'}</td>
                    <td className="cell-actions"><Btn size="sm" onClick={() => { select(item); window.scrollTo(0, 0); }}>Open</Btn></td>
                  </tr>
                ))}</tbody>
              </table></TableWrap>
            )}
          </Section>}
        </>}
        {queue.canQuery && <FinanceQueries api={api} queries={queriesOnly ? openQueries : queue.queries} onlyOpen={!!queriesOnly} onSaved={reload} />}
        {!selectedId && lookup}
      </>}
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

function FinanceQueries({ api, queries, onlyOpen, onSaved }: { api: WorkspaceAPI; queries: FinanceQuery[]; onlyOpen: boolean; onSaved: () => void }) {
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const zone = api.session.timeZone;
  return (
    <Section title="Finance queries" note={onlyOpen ? 'Open queries only' : 'Open first, then those answered in the last 14 days'}>
      {error && <Notice tone="risk">{error}</Notice>}
      {queries.length === 0 ? <Empty title={onlyOpen ? 'No open finance queries' : 'No finance queries'} /> : <div className="rows reporting-list">{queries.map((q) => (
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

function CaseLedger({ api, record, context, caseRef, slots, refresh }: {
  api: WorkspaceAPI;
  record: CaseOutcomes;
  context?: RegisterItem;
  caseRef?: string;
  slots: SlotItem[];
  refresh: () => Promise<void>;
}) {
  const [dialog, setDialog] = useState<LedgerDialog>(null);
  const [filter, setFilter] = useState<'open' | 'all'>('all');
  const [stale, setStale] = useState(false);
  const finance = record.finance;
  const isOutstanding = (posting: Posting) => awaitsRemittance(posting, finance ?? []);
  const remaining = (posting: Posting) => remainingPostingMinor(posting, finance ?? []);
  const rows = finance?.filter((posting) => filter === 'all' || isOutstanding(posting));
  const entries = record.register?.filter((entry) => !context || entry.operationRef === context.operationRef);
  const moves = operationSlotOutcomes(record.caseId, entries, slots);
  const zone = api.session.timeZone;
  if (stale) return <Notice tone="warn">Look up this case again to view the saved update.</Notice>;
  return (
    <>
      <Card className="reporting-context">
        <dl className="reporting-facts">
          <div><dt>Waiting-list reference</dt><dd>{caseRef ?? <span className="num">{record.caseId}</span>}</dd></div>
          {context && <div><dt>Selected operation</dt><dd className="num">{context.operationRef}</dd></div>}
          {context && <div><dt>Register linked</dt><dd>{dateTime(context.linkedAt, zone)}</dd></div>}
          {!context && entries && entries.length > 0 && <div><dt>Register operations</dt><dd>{entries.map((entry) => entry.operationRef).join(', ')}</dd></div>}
        </dl>
        {moves.length > 0 && <div className="reporting-list">
          {moves.map((move) => (
            <div className="row" key={move.moveId}>
              <span className="row-main"><strong>{move.hasDestinationSlot && (!move.destination || move.destination === 'unresolved') ? 'Destination slot needs an outcome' : 'Confirmed move'}</strong><small>Move confirmed {dateTime(move.verifiedAt, zone)}</small></span>
              <LinkBtn to={`/finance/slots?${new URLSearchParams({
                move: move.moveId,
                ...(context && { operationLinkedAt: context.linkedAt }),
              })}`} size="sm">View slot outcomes</LinkBtn>
            </div>
          ))}
        </div>}
      </Card>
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
        {rows?.length ? <div className="rows reporting-list">
          {rows.map((posting) => {
            const balance = remaining(posting);
            const partiallyReversed = balance > 0 && balance < posting.amountMinor;
            return <div key={posting.postingId} className="row">
              <span className="row-main">
                <strong className="num">{posting.postingRef}</strong>
                <small>{labelOf(posting.kind)} · {formatPostingAmount(posting)}</small>
                <small>Posted on {posting.postedOn} · {posting.settledOn ? `Settled on ${posting.settledOn}`
                  : isOutstanding(posting) ? 'Awaiting settlement' : Number.isSafeInteger(posting.amountMinor) ? 'No settlement due' : 'Check settlement status'}</small>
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
        <p className="reporting-explainer">
          {context && <>Operation <strong className="num">{context.operationRef}</strong>. </>}
          {dialog.mode !== 'posting' && <>{formatPostingAmount(dialog.posting)} posted on {dialog.posting.postedOn}.</>}
        </p>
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
  const search = useSearch();
  const linkedMove = search.get('move') ?? '';
  const linkedOperationTime = search.get('operationLinkedAt');
  const initialMove = isRecordId(linkedMove) ? linkedMove : undefined;
  const selectedId = selected ?? initialMove;
  const zone = api.session.timeZone;
  const slots = queue?.slots ?? [];
  const open = (item: SlotItem) =>
    (item.hasOriginSlot !== false && (!item.origin || item.origin === 'unresolved')) ||
    (item.hasDestinationSlot !== false && (!item.destination || item.destination === 'unresolved'));
  const lookup = queue?.canRecordSlots && (
    <Section title="Review a move">
      <RecordLookup key={initialMove} selected={selectedId} label="CaseBaton move ID" get={(id) => api.get('/moves/{move}/slot-dispositions', { path: slotDispositionParams(id) })}>
        {(record, replace, refresh) => {
          const item = slots.find((slot) => slot.moveId === record.moveId);
          const operation = queue.register.find((entry) => entry.caseId === item?.caseId && entry.linkedAt === linkedOperationTime);
          return <FormerSlotReview key={record.moveId} api={api} record={record}
            item={item} operation={operation} canPost={queue.canPost}
            refresh={async () => { replace(await refresh()); reload(); }} />;
        }}
      </RecordLookup>
    </Section>
  );
  return (
    <>
      <PageHead title="Slot outcomes" sub="Follow up the destination and any former staffed slot after a confirmed move." />
      {error && <Notice tone="risk">{error}</Notice>}
      {selectedId && lookup}
      {queue && (queue.canRecordSlots ? <Section title="Confirmed moves" note={`${slots.filter(open).length} moves with slots needing an outcome`}>
        {slots.length === 0 ? <Empty title="No confirmed moves yet" /> : <div className="rows reporting-list">{slots.map((item) => (
          <div key={item.moveId} className={`row ${selectedId === item.moveId ? 'is-selected' : ''}`}>
            <span className="row-main"><strong>Case <CaseRef id={item.caseId} caseRef={item.caseRef} /></strong><small>Move confirmed {dateTime(item.verifiedAt, zone)}</small></span>
            <span className="reporting-slot-badges">
              {item.hasOriginSlot === false
                ? <Pill tone="plain">Former slot: waiting list</Pill>
                : <Pill tone={!item.origin || item.origin === 'unresolved' ? 'warn' : 'ok'}>Former slot: {item.origin ? dispositions[item.origin] : 'No outcome'}</Pill>}
              {item.hasDestinationSlot !== false && (
                <Pill tone={!item.destination || item.destination === 'unresolved' ? 'warn' : 'info'}>New slot: {item.destination ? dispositions[item.destination] : 'No outcome'}</Pill>
              )}
            </span>
            <Btn size="sm" onClick={() => { select(item.moveId); window.scrollTo(0, 0); }}>Open</Btn>
          </div>
        ))}</div>}
      </Section> : <Notice>Your account cannot record slot outcomes.</Notice>)}
      {!selectedId && lookup}
    </>
  );
}

function slotDisposition(value: string | undefined) {
  return Object.keys(dispositions).find((choice): choice is keyof typeof dispositions => choice === value);
}

function FormerSlotReview({ api, record, item, operation, canPost, refresh }: {
  api: WorkspaceAPI;
  record: SlotDispositions;
  item?: SlotItem;
  operation?: RegisterItem;
  canPost: boolean;
  refresh: () => Promise<void>;
}) {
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
      <Section title={item ? `Slot outcomes for ${item.caseRef}` : 'Move slot outcomes'}
        note={operation && `Opened from operation ${operation.operationRef}`}
        aside={canPost && item && <LinkBtn to={`/finance?${new URLSearchParams({
          case: item.caseId,
          ...(operation && { operationLinkedAt: operation.linkedAt }),
        })}`} size="sm">Open case ledger</LinkBtn>}>
        <div className="rows reporting-list">{endpoints.map(({ kind, title, hasSlot, slot }) => {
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

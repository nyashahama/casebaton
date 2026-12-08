import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { ApiError, holdMessage, type ApiBody } from '../data/api';
import type { CaseFacts } from '../data/live';
import { collect, type OpeningSummary } from '../data/operations';
import { useStore } from '../data/store';
import type { Task } from '../data/types';
import { Btn, Card, Check, Field, KV, Notice, Section } from '../ui/ui';
import { dateTime, ObservedAt, sentence } from './operation-ui';
import { procedureName } from '../data/words';

type ClinicalReview = NonNullable<NonNullable<Task['live']>['clinicalReview']>;

export function LiveTaskActions({ task, evidence = true }: { task: Task; evidence?: boolean }) {
  const { api } = useStore();
  const [message, setMessage] = useState('');
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [reason, setReason] = useState('');
  const [assignee, setAssignee] = useState('');
  const [loadedReview, setLoadedReview] = useState<ClinicalReview>();

  const details = task.live;
  useEffect(() => {
    if (!api || !details || details.kind !== 'clinical_list_review' || details.clinicalReview) return;
    let active = true;
    api.get('/tasks/{task}', { path: { task: task.id } }).then((detail) => {
      if (active && detail.clinicalReview) setLoadedReview(detail.clinicalReview);
    }, () => undefined);
    return () => { active = false; };
  }, [api, task.id, details]);

  if (!api || !details || !['open', 'in_progress', 'awaiting_evidence'].includes(task.state)) return null;
  const review = details.clinicalReview ?? loadedReview;
  const followUp = ['displacement_follow_up', 'patient_follow_up', 'move_follow_up', 'move_withdrawal_follow_up'].includes(details.kind);
  const command = async (action: ApiBody<'/tasks/{task}/actions'>['action'],
    fields: Pick<ApiBody<'/tasks/{task}/actions'>, 'ownerStaffId' | 'bookingObservationId'> = {}) => {
    setBusy(true);
    setMessage('');
    setSaved(false);
    try {
      await api.post('/tasks/{task}/actions', { path: { task: task.id }, body: { action, reason: reason.trim() || 'Reviewed assigned work', ...fields }, version: details.version });
      setSaved(true);
      api.refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'The task could not be updated.');
    } finally {
      setBusy(false);
    }
  };
  return <>
    {evidence && ['funding', 'clinical', 'anaesthesia', 'resources'].includes(details.kind) &&
      <EvidenceForm key={task.id + ':' + details.version} task={task} />}
    <Section title="Task actions">
      <Card>
        <div className="form">
          {review && <KV items={[
            ['Published list', `${review.listedProcedure} · ${review.listedSide}`],
            ['Operative case', `${review.caseProcedure} · ${review.caseSide}`],
          ]} />}
          {review && !review.canConfirm && <Notice tone="warn">The current list is not ready for confirmation.</Notice>}
          {message && <Notice tone="risk">{message} <Btn onClick={api.refresh}>Refresh</Btn></Notice>}
          {saved && <Notice tone="ok">Task updated.</Notice>}
          <Field label={followUp ? 'Witnessed follow-up reference' : 'Action reason'}><input value={reason} onChange={(event) => setReason(event.target.value)} /></Field>
          <div className="actions">
            {task.state === 'open' && <Btn disabled={busy} onClick={() => void command('acknowledge')}>Accept task</Btn>}
            {(followUp || review?.canConfirm) && <Btn variant="primary" disabled={busy || !reason.trim()}
              onClick={() => void command('resolve', review ? { bookingObservationId: review.bookingObservationId } : {})}>
              {review ? 'Confirm current list' : 'Resolve follow-up'}
            </Btn>}
            {task.escalation !== '—' && <Btn disabled={busy || !reason.trim()} onClick={() => void command('escalate')}>Escalate</Btn>}
          </div>
          {details.assignees && (details.assignees.length ? <div className="form-row">
            <Field label="Hand over to" hint="People who can see this case and manage its tasks.">
              <select value={assignee} onChange={(event) => setAssignee(event.target.value)}>
                <option value="">Choose a person</option>
                {details.assignees.map((person) => <option key={person.staffId} value={person.staffId}>{person.name}</option>)}
              </select>
            </Field>
            <div className="field"><Btn disabled={busy || !assignee || !reason.trim()} onClick={() => void command('handover', { ownerStaffId: assignee })}>Hand over</Btn></div>
          </div> : <p className="body-sm">Nobody else can take this task over.</p>)}
        </div>
      </Card>
    </Section>
  </>;
}

type EvidenceState = { facts: CaseFacts } | { error: string };
export type EvidenceKind = 'funding' | 'clinical' | 'anaesthesia' | 'resources';

const allEvidenceKinds: { kind: EvidenceKind; cap: string; label: string }[] = [
  { kind: 'funding', cap: 'verify_funding', label: 'Funding verification' },
  { kind: 'clinical', cap: 'verify_clinical', label: 'Clinical verification' },
  { kind: 'anaesthesia', cap: 'verify_anaesthesia', label: 'Anaesthesia verification' },
  { kind: 'resources', cap: 'verify_resources', label: 'Resources verification' },
];

export function CaseEvidenceRecorder({ caseId, kind, bookingId, openingId, title, onSaved }: {
  caseId: string; kind: EvidenceKind; bookingId?: string | null; openingId?: string | null; title: string; onSaved?: () => void;
}) {
  const { api } = useStore();
  const [read, setRead] = useState<EvidenceState>();
  const [review, setReview] = useState(0);
  useEffect(() => {
    if (!api) return;
    let current = true;
    setRead(undefined);
    const query = openingId ? { openingId } : { bookingId: bookingId || undefined };
    api.get('/cases/{case}', { path: { case: caseId }, query }).then((facts) => {
      if (current) setRead({ facts });
    }, (error) => {
      if (current) setRead({ error: error instanceof Error ? error.message : 'Evidence target unavailable.' });
    });
    return () => { current = false; };
  }, [api, caseId, bookingId, openingId, review]);
  if (!api) return null;
  if (!read) return <Notice tone="info">Loading current evidence target.</Notice>;
  if ('error' in read) return <Notice tone="warn">Evidence target unavailable. {read.error}</Notice>;
  const facts = read.facts;
  const funding = kind === 'funding';
  const permitted = funding ? facts.permittedActions.includes('verify_funding') : api.session.capabilities.includes(`verify_${kind}`);
  if (!permitted) return <Notice tone="warn">Your current grant does not allow this evidence to be recorded.</Notice>;
  if (facts.holdReason && funding) return <Notice tone="warn">Funding verification is on hold. {holdMessage(facts.holdReason)}</Notice>;
  return <EvidenceFields key={`${caseId}:${kind}:${openingId ?? bookingId ?? 'case'}:${review}`} title={title} facts={facts} funding={funding}
    onReview={() => setReview(review + 1)}
    save={async (fields) => {
      const providerId = facts.providerId ?? fields.providerId;
      if (!providerId) throw new Error('Enter the provider reference for this evidence.');
      const scope = {
        facilityId: api.session.facilityId,
        ...(funding ? { planId: facts.planId } : {}),
        providerId,
        procedure: facts.procedure,
        side: facts.side,
        validFrom: fields.from,
        validThrough: fields.through,
      };
      const saved = await api.post('/cases/{case}/evidence', {
        path: { case: caseId }, version: facts.caseVersion,
        body: {
          kind, status: fields.status,
          ...(facts.openingId ? { openingId: facts.openingId, openingVersion: facts.openingVersion }
            : facts.bookingId ? { bookingId: facts.bookingId } : {}),
          issuer: fields.issuer, sourceRef: fields.reference, observedAt: fields.observedAt, scope,
        },
      });
      setRead((current) => current && 'facts' in current && current.facts === facts
        ? { facts: { ...facts, caseVersion: saved.caseVersion } }
        : current);
      api.refresh();
      onSaved?.();
    }} />;
}

export function CaseVerificationPanel({ caseId, bookingId, fixedOpeningId, allowedKinds, onSaved }: {
  caseId: string; bookingId?: string | null; fixedOpeningId?: string; allowedKinds?: EvidenceKind[]; onSaved?: () => void;
}) {
  const { api } = useStore();
  const [openings, setOpenings] = useState<OpeningSummary[]>([]);
  const permittedKinds = allEvidenceKinds.filter((item) =>
    api?.session.capabilities.includes(item.cap) && (!allowedKinds || allowedKinds.includes(item.kind)));
  const [kind, setKind] = useState<EvidenceKind>(permittedKinds[0]?.kind ?? 'funding');
  const [target, setTarget] = useState<string>(fixedOpeningId ? `opening:${fixedOpeningId}` : bookingId ? 'booking' : '');
  useEffect(() => {
    if (!api || fixedOpeningId) return;
    let active = true;
    collect((cursor) => api.get('/openings', { query: { cursor } })).then((items) => {
      if (active) setOpenings(items);
    }, () => {
      if (active) setOpenings([]);
    });
    return () => { active = false; };
  }, [api, fixedOpeningId]);
  if (!api || !permittedKinds.length) return null;
  const activeKind = permittedKinds.some((k) => k.kind === kind) ? kind : permittedKinds[0].kind;
  const effectiveTarget = fixedOpeningId
    ? `opening:${fixedOpeningId}`
    : target === 'case' && activeKind === 'funding'
      ? (openings[0] ? `opening:${openings[0].openingId}` : '')
      : target || (bookingId ? 'booking' : openings[0] ? `opening:${openings[0].openingId}` : activeKind !== 'funding' ? 'case' : '');
  const selectedOpening = fixedOpeningId ?? (effectiveTarget.startsWith('opening:') ? effectiveTarget.slice(8) : undefined);
  const selectedBooking = !selectedOpening && effectiveTarget === 'booking' ? bookingId : undefined;
  const zone = api.session.timeZone;
  return <Section title={fixedOpeningId ? 'Record opening readiness evidence' : 'Record verification evidence'}
    note="Choose the readiness check and whether it applies to the current booking or a staffed opening.">
    <Card>
      <div className="form-row">
        {permittedKinds.length > 1 && <Field label="Verification kind">
          <select value={activeKind} onChange={(e) => setKind(e.target.value as EvidenceKind)}>
            {permittedKinds.map((item) => <option key={item.kind} value={item.kind}>{item.label}</option>)}
          </select>
        </Field>}
        {!fixedOpeningId && <Field label="Target">
          <select value={effectiveTarget} onChange={(e) => setTarget(e.target.value)}>
            <option value="" disabled>Choose a booking or staffed opening</option>
            {bookingId && <option value="booking">Current booking</option>}
            {!bookingId && activeKind !== 'funding' && <option value="case">Waiting-list case (unbooked)</option>}
            {openings.map((o) => <option key={o.openingId} value={`opening:${o.openingId}`}>
              Staffed opening · {dateTime(o.startsAt, zone)}
            </option>)}
          </select>
        </Field>}
      </div>
    </Card>
    {(selectedOpening || selectedBooking || (effectiveTarget === 'case' && activeKind !== 'funding')) ? (
      <CaseEvidenceRecorder key={effectiveTarget} caseId={caseId} kind={activeKind} bookingId={selectedBooking} openingId={selectedOpening}
        title={`${sentence(activeKind)} evidence`} onSaved={onSaved} />
    ) : <Notice tone="info">No staffed opening is currently available for this unbooked case.</Notice>}
  </Section>;
}

function EvidenceForm({ task }: { task: Task }) {
  const live = task.live!;
  return <CaseEvidenceRecorder caseId={task.caseId!} kind={live.kind as EvidenceKind}
    bookingId={live.bookingId} openingId={live.openingId} title={task.title} />;
}

type EvidenceInput = { issuer: string; reference: string; observedAt: string; status: string; from: string; through: string; providerId?: string };

function EvidenceFields({ title, facts, funding, save, onReview }: {
  title: string; facts: CaseFacts; funding: boolean; save(fields: EvidenceInput): Promise<void>; onReview(): void;
}) {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ content: ReactNode; ok: boolean }>();
  const [stale, setStale] = useState(false);
  const [checked, setChecked] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!checked) return;
    const data = new FormData(event.currentTarget);
    const field = (name: string) => String(data.get(name) ?? '').trim();
    const observedAt = field('observedAt');
    setBusy(true);
    setResult(undefined);
    try {
      await save({ issuer: field('issuer'), reference: field('reference'), observedAt, status: field('status'),
        from: field('from'), through: field('through'), providerId: field('providerId') || undefined });
      setResult({ ok: true, content: 'Evidence saved.' });
    } catch (error) {
      setStale(error instanceof ApiError && error.status === 412);
      setResult({ ok: false, content: error instanceof Error ? error.message : 'Evidence could not be saved.' });
    } finally {
      setBusy(false);
    }
  }

  return <Section title={title} note={`Case version ${facts.caseVersion}`}>
    <Card><form className="form" onSubmit={submit}>
      <KV items={[
        [facts.openingId ? 'Opening date' : 'Booking date', facts.bookingDate], ['Provider', facts.providerId ?? '—'],
        ['Procedure and side', `${procedureName(facts.procedure)} · ${facts.side}`],
        ...(funding ? [['Plan', facts.planId ?? '—'] as [string, string]] : []),
      ]} />
      {result && <Notice tone={result.ok ? 'ok' : 'risk'}>
        {result.content}
        {stale && <Btn onClick={onReview}>Review updated booking</Btn>}
        {result.ok && <Btn onClick={onReview}>Record another check</Btn>}
      </Notice>}
      <div className="form-row">
        <Field label="Source issuer"><input name="issuer" required placeholder={funding ? 'SCHEME1' : 'theatre'} /></Field>
        <Field label="Source record reference"><input name="reference" required /></Field>
        <ObservedAt />
      </div>
      {!facts.providerId && !funding && <Field label="Provider reference" hint="Surgeon source reference (e.g. DR4)."><input name="providerId" required /></Field>}
      <div className="form-row">
        <Field label="Decision"><select name="status">{(funding ? ['approved'] : ['verified', 'needs_review', 'unavailable', 'denied', 'withdrawn'])
          .map((status) => <option key={status} value={status}>{sentence(status)}</option>)}</select></Field>
        <Field label="Valid from"><input type="date" name="from" defaultValue={facts.bookingDate} required /></Field>
        <Field label="Valid through"><input type="date" name="through" defaultValue={facts.bookingDate} required /></Field>
      </div>
      <Check checked={checked} onChange={() => setChecked(!checked)}>I checked that the source record applies to these booking details.</Check>
      <div><Btn variant="primary" type="submit" disabled={busy || stale || !checked || result?.ok}>Save evidence</Btn></div>
    </form></Card>
  </Section>;
}

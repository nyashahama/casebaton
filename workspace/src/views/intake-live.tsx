// Verified intake: register a staffed session, a new patient and case, a waiting-list check
// or a newly issued booking identity. Each form records what the clerk checked in the
// hospital's own system. See docs/api/intake.md.
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import type { SourceSummary } from '../data/operations';
import { useStore } from '../data/store';
import { Btn, Card, Empty, Field, Notice, PageHead, Segmented } from '../ui/ui';
import { field, OperationForm } from './operation-ui';

type StaffOption = { staffId: string; subject: string };
type Options = {
  sourceId: string; activeEpochId: string; canRegisterSession: boolean; canRegisterCase: boolean;
  roomRefs: string[]; surgeonRefs: string[];
  practices: { practiceId: string; practiceRef: string; clinicalOwners: StaffOption[]; fundingLiaisons: StaffOption[] }[];
};
type Saved = { label: string; detail: ReactNode };
type Tab = 'session' | 'case' | 'waiting' | 'booking';

// A local date-time input as an RFC 3339 instant with an offset.
const instant = (local: string) => new Date(local).toISOString();
const nowLocal = () => {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
};

function Evidence() {
  return <div className="form-row">
    <Field label="Source record reference" hint="An opaque locator for what you checked. No names, diagnoses or contact details.">
      <input name="reference" required maxLength={512} />
    </Field>
    <Field label="Checked at" hint="When you looked at the hospital record."><input name="observedAt" type="datetime-local" required defaultValue={nowLocal()} /></Field>
  </div>;
}

export function LiveIntake() {
  const { api, state } = useStore();
  const [sources, setSources] = useState<SourceSummary[]>();
  const [sourceId, setSourceId] = useState('');
  const [options, setOptions] = useState<Options>();
  const [error, setError] = useState('');
  const [tab, setTab] = useState<Tab>('case');
  const [saved, setSaved] = useState<Saved>();

  useEffect(() => {
    api!.get<{ items: SourceSummary[] }>('/sources').then((value) => {
      const usable = value.items.filter((s) => s.activeEpochId);
      setSources(usable);
      setSourceId((current) => current || usable[0]?.sourceId || '');
    }, (failure: unknown) => setError(failure instanceof Error ? failure.message : 'Sources could not be loaded.'));
  }, [api]);
  const loadOptions = useCallback(() => {
    if (!sourceId) return;
    api!.get<Options>(`/sources/${sourceId}/intake-options`).then((value) => { setOptions(value); setError(''); },
      (failure: unknown) => { setOptions(undefined); setError(failure instanceof Error ? failure.message : 'Intake is unavailable.'); });
  }, [api, sourceId]);
  useEffect(loadOptions, [loadOptions]);

  const source = sources?.find((s) => s.sourceId === sourceId);
  const post = <T,>(path: string, body: Record<string, unknown>, version?: number) =>
    api!.post<T>(`/sources/${sourceId}${path}`, body, version);
  const evidence = (values: FormData) => ({
    epochId: options!.activeEpochId, reference: field(values, 'reference'), observedAt: instant(field(values, 'observedAt')),
  });
  const done = (label: string, detail: ReactNode) => { setSaved({ label, detail }); api!.refresh(); loadOptions(); };
  const cases = Object.values(state.cases).sort((a, b) => (a.label ?? a.id).localeCompare(b.label ?? b.id));

  return (
    <>
      <PageHead title="Register from the hospital record" back={{ to: '/clerk/lists', label: 'Theatre lists' }}
        sub="Introduce sessions, patients and bookings after checking the hospital’s own system. Lists are still published from the full roster file." />
      {error && <Notice tone="risk">{error}</Notice>}
      {sources && sources.length === 0 && <Empty title="No hospital source with an active epoch is configured for your account" />}
      {sources && sources.length > 1 && <Card><Field label="Hospital source">
        <select value={sourceId} onChange={(e) => setSourceId(e.target.value)}>
          {sources.map((s) => <option key={s.sourceId} value={s.sourceId}>{s.sourceRef} · epoch {s.activeEpochKey}</option>)}
        </select>
      </Field></Card>}
      {saved && <Notice tone="ok" icon="check" action={<Btn size="sm" variant="ghost" onClick={() => setSaved(undefined)}>Dismiss</Btn>}>
        <strong>{saved.label}.</strong> {saved.detail}
      </Notice>}
      {options && <>
        <div className="filters"><Segmented label="What to register" value={tab} onChange={(next) => { setTab(next); setSaved(undefined); }} options={[
          { value: 'case', label: 'Patient and case' }, { value: 'session', label: 'Staffed session' },
          { value: 'waiting', label: 'Waiting-list check' }, { value: 'booking', label: 'Booking identity' },
        ]} /></div>

        {tab === 'session' && (options.canRegisterSession ? <Card>
          <OperationForm key="session" label="Register session" onSubmit={async (values) => {
            const result = await post<{ sessionId: string }>('/sessions', {
              ...evidence(values), sessionRef: field(values, 'sessionRef'), roomRef: field(values, 'roomRef'),
              surgeonRef: field(values, 'surgeonRef'), startsAt: instant(field(values, 'startsAt')), endsAt: instant(field(values, 'endsAt')),
            });
            done('Session registered', <>Publish its roster with session reference <strong>{field(values, 'sessionRef')}</strong>. ID {result.sessionId.slice(0, 8)}.</>);
          }}>
            <div className="form-row">
              <Field label="Session reference" hint="Exactly as the roster will name it."><input name="sessionRef" required maxLength={120} /></Field>
              <Field label="Room"><select name="roomRef" required>{options.roomRefs.map((r) => <option key={r}>{r}</option>)}</select></Field>
              <Field label="Surgeon"><select name="surgeonRef" required>{options.surgeonRefs.map((r) => <option key={r}>{r}</option>)}</select></Field>
            </div>
            <div className="form-row">
              <Field label="Starts"><input name="startsAt" type="datetime-local" required /></Field>
              <Field label="Ends"><input name="endsAt" type="datetime-local" required /></Field>
            </div>
            <Evidence />
          </OperationForm>
        </Card> : <Empty title="Your account cannot register sessions for this source" />)}

        {tab === 'case' && (options.canRegisterCase ? <CaseForm options={options} evidence={evidence} post={post} done={done} /> :
          <Empty title="Your account cannot register cases for this source" />)}

        {tab === 'waiting' && <Card>
          <OperationForm key="waiting" label="Record waiting-list check" onSubmit={async (values) => {
            const c = state.cases[field(values, 'caseId')];
            await post(`/cases/${c.id}/waiting-observations`, {
              ...evidence(values), caseRef: field(values, 'caseRef'), waitingListRef: field(values, 'waitingListRef'),
            }, c.version);
            done('Waiting-list entry verified', <>{c.label} can now be screened for an earlier date.</>);
          }}>
            <p className="body-sm">Confirm the patient is still on the hospital waiting list and has no current booking.</p>
            <div className="form-row">
              <Field label="Case"><select name="caseId" required defaultValue="">
                <option value="" disabled>Choose a case</option>
                {cases.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
              </select></Field>
              <Field label="Hospital episode reference"><input name="caseRef" required maxLength={120} /></Field>
              <Field label="Waiting-list reference"><input name="waitingListRef" required maxLength={120} /></Field>
            </div>
            <Evidence />
          </OperationForm>
        </Card>}

        {tab === 'booking' && <Card>
          <OperationForm key="booking" label="Register booking identity" onSubmit={async (values) => {
            const c = state.cases[field(values, 'caseId')];
            const result = await post<{ bookingId: string }>(`/cases/${c.id}/booking-identities`, {
              ...evidence(values), caseRef: field(values, 'caseRef'), bookingRef: field(values, 'bookingRef'),
            }, c.version);
            done('Booking identity registered', <>Use booking reference <strong>{field(values, 'bookingRef')}</strong> in the roster for {c.label}. ID {result.bookingId.slice(0, 8)}.</>);
          }}>
            <p className="body-sm">Record a new appointment key the hospital issued for a known case.</p>
            <div className="form-row">
              <Field label="Case"><select name="caseId" required defaultValue="">
                <option value="" disabled>Choose a case</option>
                {cases.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
              </select></Field>
              <Field label="Hospital episode reference"><input name="caseRef" required maxLength={120} /></Field>
              <Field label="Booking reference"><input name="bookingRef" required maxLength={120} /></Field>
            </div>
            <Evidence />
          </OperationForm>
        </Card>}
        {source && <p className="foot">Source {source.sourceRef} · active epoch {source.activeEpochKey}. A stale or future check time is refused.</p>}
      </>}
    </>
  );
}

function CaseForm({ options, evidence, post, done }: {
  options: Options;
  evidence: (values: FormData) => Record<string, unknown>;
  post: <T>(path: string, body: Record<string, unknown>) => Promise<T>;
  done: (label: string, detail: ReactNode) => void;
}) {
  const [practiceId, setPracticeId] = useState(options.practices[0]?.practiceId ?? '');
  useEffect(() => {
    if (!options.practices.some((p) => p.practiceId === practiceId)) {
      setPracticeId(options.practices[0]?.practiceId ?? '');
    }
  }, [options.practices, practiceId]);
  const practice = options.practices.find((p) => p.practiceId === practiceId);
  if (!options.practices.length) return <Empty title="No practice has both a clinical owner and a funding liaison you can assign" />;
  return <Card>
    <OperationForm key="case" label="Register patient and case" onSubmit={async (values) => {
      const result = await post<{ caseId: string }>('/cases', {
        ...evidence(values),
        patientIssuer: field(values, 'patientIssuer'), patientId: field(values, 'patientId'), caseRef: field(values, 'caseRef'),
        practiceId, clinicalOwnerId: field(values, 'clinicalOwnerId'), fundingLiaisonId: field(values, 'fundingLiaisonId'),
        procedureCode: field(values, 'procedureCode'), side: field(values, 'side'),
        ...(field(values, 'planRef') && { planRef: field(values, 'planRef') }),
        priority: field(values, 'priority'), waitingSince: instant(field(values, 'waitingSince')), waitingListRef: field(values, 'waitingListRef'),
      });
      done('Case registered', <>Waiting-list reference <strong>{field(values, 'waitingListRef')}</strong>. Clinical and funding work is assigned. ID {result.caseId.slice(0, 8)}.</>);
    }}>
      <div className="form-row">
        <Field label="Patient number issuer" hint="For example the hospital’s MRN namespace."><input name="patientIssuer" required maxLength={120} /></Field>
        <Field label="Patient number"><input name="patientId" required maxLength={120} autoComplete="off" /></Field>
        <Field label="Hospital episode reference"><input name="caseRef" required maxLength={120} /></Field>
      </div>
      <div className="form-row">
        <Field label="Procedure code"><input name="procedureCode" required maxLength={60} defaultValue="CATARACT" /></Field>
        <Field label="Side"><select name="side" required defaultValue=""><option value="" disabled>Choose</option><option value="left">Left</option><option value="right">Right</option></select></Field>
        <Field label="Funding plan reference" hint="Optional"><input name="planRef" maxLength={120} /></Field>
      </div>
      <div className="form-row">
        <Field label="Clinical priority"><select name="priority" required defaultValue="routine"><option value="urgent">Urgent</option><option value="routine">Routine</option></select></Field>
        <Field label="On the waiting list since"><input name="waitingSince" type="datetime-local" required /></Field>
        <Field label="Waiting-list reference"><input name="waitingListRef" required maxLength={120} /></Field>
      </div>
      <div className="form-row">
        <Field label="Practice"><select value={practiceId} onChange={(e) => setPracticeId(e.target.value)}>
          {options.practices.map((p) => <option key={p.practiceId} value={p.practiceId}>{p.practiceRef}</option>)}
        </select></Field>
        <Field label="Clinical owner"><select name="clinicalOwnerId" required key={`o-${practiceId}`}>
          {practice?.clinicalOwners.map((s) => <option key={s.staffId} value={s.staffId}>{s.subject}</option>)}
        </select></Field>
        <Field label="Funding liaison"><select name="fundingLiaisonId" required key={`l-${practiceId}`}>
          {practice?.fundingLiaisons.map((s) => <option key={s.staffId} value={s.staffId}>{s.subject}</option>)}
        </select></Field>
      </div>
      <Evidence />
    </OperationForm>
  </Card>;
}

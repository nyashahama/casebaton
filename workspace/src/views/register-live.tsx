import type { ApiResult } from '../data/api';
// The theatre register records what actually happened to each operation, from the hospital's
// register. Reports and finance build on these entries. A cohort freezes which sessions and
// cases a pilot report compares.
import { useEffect, useState } from 'react';
import type { WorkspaceAPI } from '../data/api';
import { caseOutcomeParams, recordRegisterCorrection, type CaseOutcomes, type RegisterOutcomeEntry } from '../data/finance';
import type { SourceSummary } from '../data/operations';
import { useStore } from '../data/store';
import { Btn, Card, Empty, Field, Modal, Notice, PageHead, Pill, Section } from '../ui/ui';
import { recordWitness, useWitnessSources, WitnessFields } from './finance';
import { dateTime, field, fieldChoice, OperationForm, sentence, ZonedTime } from './operation-ui';
import { procedureName } from '../data/words';

const registerDispositions = ['completed', 'cancelled', 'deferred', 'voided'] as const;

type SourceSession = SourceSummary['sessions'][number];
type DirectoryCaseItem = Pick<ApiResult<'get', '/workspace'>['cases'][number], 'id' | 'label' | 'priority' | 'waitingSince'>;

export function LiveRegister() {
  const { api, state } = useStore();
  const sources = useWitnessSources(api!);
  const [sourceSessions, setSourceSessions] = useState<SourceSession[]>([]);
  const [caseId, setCaseId] = useState('');
  const [record, setRecord] = useState<CaseOutcomes>();
  const [sessionId, setSessionId] = useState('');
  const [revision, refresh] = useState(0);
  const [saving, setSaving] = useState(false);
  const [revising, setRevising] = useState<RegisterOutcomeEntry>();
  const [saved, setSaved] = useState('');
  const [loadError, setLoadError] = useState('');
  useEffect(() => {
    api!.get('/sources').then(
      (res) => setSourceSessions(res.items.flatMap((s) => s.sessions)),
      () => setSourceSessions([]),
    );
  }, [api]);
  const cases = Object.values(state.cases).sort((a, b) => (a.label ?? a.id).localeCompare(b.label ?? b.id));
  const chosen = state.cases[caseId];
  const zone = api!.session.timeZone;
  const matches = record?.confirmedMoves?.filter(move => move.sessionId === sessionId) ?? [];
  useEffect(() => {
    let active = true;
    setRecord(undefined);
    setLoadError('');
    if (!caseId) return;
    api!.get('/cases/{case}/outcomes', { path: caseOutcomeParams(caseId) }).then(
      value => { if (active) setRecord(value); },
      error => { if (active) setLoadError(error instanceof Error ? error.message : 'Register outcomes could not be loaded.'); },
    );
    return () => { active = false; };
  }, [api, caseId, revision]);
  return (
    <>
      <PageHead title="Theatre register" sub="Record or correct the outcome shown in the hospital register." />
      {saved && <Notice tone="ok" icon="check">{saved}</Notice>}
      {loadError && <Notice tone="risk" action={<Btn onClick={() => refresh(n => n + 1)}>Retry</Btn>}>{loadError}</Notice>}
      {chosen && !loadError && record?.caseId !== caseId && <p role="status">Checking outcomes for {chosen.label}…</p>}
      <Card className="register-case">
        <Field label="Case">
          <select value={caseId} disabled={saving} onChange={e => {
            setCaseId(e.target.value);
            setSessionId(state.cases[e.target.value]?.slot?.sessionId ?? '');
            setSaved('');
            setRevising(undefined);
          }}>
            <option value="">Choose a case</option>
            {cases.map((c) => <option key={c.id} value={c.id}>{c.label ?? c.id} · {c.eye} · {procedureName(c.procedure)}{c.slot ? '' : ' (unbooked)'}</option>)}
          </select>
        </Field>
        {chosen && <p className="body-sm"><strong>{chosen.label}</strong> · {procedureName(chosen.procedure)}, {chosen.eye.toLowerCase()} eye. Correct the case first if the register differs.</p>}
      </Card>
      {chosen && record?.caseId === chosen.id && <>
        <Section title="Recorded outcomes" note={chosen.label}>
          {record.register?.length ? <div className="rows">{record.register.map((entry) => (
            <div key={entry.registerRevisionId} className="row">
              <span className="row-main">
                <strong className="num">{entry.operationRef}</strong>
                <small>{dateTime(entry.happenedAt, zone)}{entry.revision ? ` · revision ${entry.revision}` : ''}</small>
                {entry.moveId && <small>Linked to the confirmed move · {record.confirmedMoves?.find(m => m.moveId === entry.moveId)?.sessionRef ?? 'Recorded session'}</small>}
              </span>
              <Pill tone={entry.disposition === 'completed' ? 'ok' : entry.disposition === 'voided' ? 'risk' : 'plain'}>{sentence(entry.disposition)}</Pill>
              {!!sources?.length && <Btn size="sm" onClick={() => setRevising(entry)}>Revise</Btn>}
            </div>
          ))}</div> : <p className="body-sm">No outcome recorded for this case.</p>}
        </Section>
        {!record.register?.length && sources && (sources.length === 0
          ? <Notice tone="warn">Your account cannot record register evidence against any source.</Notice>
          : <Card><OperationForm key={chosen.id + ':' + record.caseVersion} label="Record outcome" onBusy={setSaving} onSubmit={async (values) => {
            const moveId = field(values, 'moveId');
            const linked = matches.find(m => m.moveId === moveId);
            if (!sessionId || (matches.length && moveId !== 'none' && !linked)) {
              throw new Error('Check the staffed session and choose the matching move or no link.');
            }
            const observation = await recordWitness(api!, field(values, 'sourceId') || sources[0].sourceId, 'register', values);
            await api!.post('/cases/{case}/outcomes', { path: caseOutcomeParams(chosen.id), body: {
              kind: 'register',
              register: {
                sourceObservationId: observation, operationRef: field(values, 'operationRef'), sessionId,
                ...(chosen.bookingId && sessionId === chosen.slot?.sessionId && { bookingId: chosen.bookingId }),
                ...(linked && { moveId: linked.moveId }),
                procedureCode: chosen.procedure, side: chosen.eye.toLowerCase(), disposition: fieldChoice(values, 'disposition', registerDispositions),
                happenedAt: field(values, 'happenedAt'),
              },
            }, version: record.caseVersion });
            setSaved(`Outcome recorded for ${chosen.label}. ${field(values, 'operationRef')}${linked ? ' · Linked to ' + linked.sessionRef : ''} · Available to finance.`);
            refresh(n => n + 1);
          }}>
            <div className="form-row">
              <Field label="Outcome"><select name="disposition" required defaultValue="">
                <option value="" disabled>Choose the recorded outcome</option>
                <option value="completed">Completed</option><option value="cancelled">Cancelled</option><option value="deferred">Deferred</option>
              </select></Field>
              <Field label="Register operation reference"><input name="operationRef" required maxLength={200} /></Field>
              <ZonedTime label="Happened at" name="happenedAt" withSeconds />
            </div>
            <div className="form-row">
              <Field label="Staffed session"><select name="sessionId" required value={sessionId} onChange={e => setSessionId(e.target.value)}>
                <option value="" disabled>Choose a staffed session</option>
                {chosen.slot && !sourceSessions.some((s) => s.sessionId === chosen.slot?.sessionId) &&
                  <option value={chosen.slot.sessionId}>Case’s booked session</option>}
                {sourceSessions.map((s) => <option key={s.sessionId} value={s.sessionId}>
                  {s.sessionRef} · {s.roomRef} · {dateTime(s.startsAt, zone)}
                </option>)}
              </select></Field>
              {matches.length > 0 && <Field label="Confirmed move" hint="Match the register to this case and session. A move does not prove the operation happened.">
                <select name="moveId" key={sessionId} defaultValue="" required>
                  <option value="" disabled>Choose a move or no link</option>
                  {matches.map(move => <option key={move.moveId} value={move.moveId}>
                    {chosen.label} · {move.sessionRef} · {dateTime(move.startsAt, zone)} · Confirmed {dateTime(move.confirmedAt, zone)}
                  </option>)}
                  <option value="none">No linked move</option>
                </select>
              </Field>}
            </div>
            {sessionId && !matches.length && <p className="body-sm">No confirmed move for this case and session. The entry will have no move link.</p>}
            <fieldset className="form-part">
              <legend>Source evidence</legend>
              <div className="form-row"><WitnessFields sources={sources} what="Register record" /></div>
            </fieldset>
          </OperationForm></Card>)}
        <Modal open={!!revising} onClose={() => setRevising(undefined)} title={revising && `Correct register entry ${revising.operationRef}`} wide>
          {revising && sources && sources.length > 0 && <OperationForm label="Save register correction" onCancel={() => setRevising(undefined)} onSubmit={async (values) => {
            const targetCaseId = field(values, 'targetCaseId') || chosen.id;
            const targetCase = state.cases[targetCaseId] ?? chosen;
            const caseCorrectionRef = field(values, 'caseCorrectionRef');
            if (targetCaseId !== chosen.id && !caseCorrectionRef) throw new Error('Enter the approved case correction reference.');
            const observation = await recordWitness(api!, field(values, 'sourceId') || sources[0].sourceId, 'register', values);
            await recordRegisterCorrection(api!, record, revising, {
              sourceObservationId: observation,
              caseId: targetCaseId,
              caseCorrectionRef,
              sessionId: field(values, 'sessionId'),
              procedureCode: targetCase.procedure,
              side: targetCase.eye.toLowerCase(),
              disposition: fieldChoice(values, 'disposition', registerDispositions),
              happenedAt: field(values, 'happenedAt'),
            });
            setRevising(undefined);
            setSaved(`Register correction saved for ${revising.operationRef}.`);
            refresh(n => n + 1);
          }}>
            <div className="form-row">
              <Field label="Corrected outcome"><select name="disposition" required defaultValue={revising.disposition}>
                <option value="completed">Completed</option><option value="cancelled">Cancelled</option>
                <option value="deferred">Deferred</option><option value="voided">Voided</option>
              </select></Field>
              <ZonedTime label="Happened at" name="happenedAt" defaultValue={revising.happenedAt} withSeconds />
            </div>
            <div className="form-row">
              <Field label="Staffed session"><select name="sessionId" required defaultValue={revising.sessionId}>
                {!sourceSessions.some((s) => s.sessionId === revising.sessionId) &&
                  <option value={revising.sessionId}>Originally recorded session</option>}
                {sourceSessions.map((s) => <option key={s.sessionId} value={s.sessionId}>
                  {s.sessionRef} · {s.roomRef} · {dateTime(s.startsAt, zone)}
                </option>)}
              </select></Field>
              <Field label="Assigned case"><select name="targetCaseId" defaultValue={chosen.id}>
                {cases.map((c) => <option key={c.id} value={c.id}>{c.label ?? c.id} · {c.eye}</option>)}
              </select></Field>
            </div>
            <Notice>Changing the case or session removes the previous booking and move links. The earlier register revision stays in history.</Notice>
            <Field label="Case correction reference (required only if changing the assigned case)">
              <input name="caseCorrectionRef" maxLength={200} />
            </Field>
            <fieldset className="form-part">
              <legend>Source evidence</legend>
              <div className="form-row"><WitnessFields sources={sources} what="Register correction" /></div>
            </fieldset>
          </OperationForm>}
        </Modal>
      </>}
    </>
  );
}

/** Define a reporting cohort from the sessions and cases this account can see. */
export function CohortForm({ api, onSaved, onCancel }: { api: WorkspaceAPI; onSaved: (id: string) => void; onCancel: () => void }) {
  const [sourceSessions, setSourceSessions] = useState<SourceSession[]>();
  const [directoryCases, setDirectoryCases] = useState<DirectoryCaseItem[]>();
  const [loadError, setLoadError] = useState('');
  const [sessions, setSessions] = useState<string[]>([]);
  const [cases, setCases] = useState<string[]>([]);
  const [eligibility, setEligibility] = useState<'included' | 'excluded' | 'missing_evidence'>('included');
  const toggle = (list: string[], set: (next: string[]) => void, id: string) => set(list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);

  useEffect(() => {
    let active = true;
    setLoadError('');
    Promise.all([
      api.get('/sources'),
      api.get('/workspace'),
    ]).then(([sourcesRes, workspaceRes]) => {
      if (!active) return;
      setSourceSessions(sourcesRes.items.flatMap((s) => s.sessions));
      setDirectoryCases(workspaceRes.cases);
    }, (error: unknown) => {
      if (active) setLoadError(error instanceof Error ? error.message : 'Sessions and cases could not be loaded.');
    });
    return () => { active = false; };
  }, [api]);
  const zone = api.session.timeZone;
  return (
    <Section title="Define a reporting cohort" note="Confirm membership before saving. It cannot be edited later.">
      <Card>
        {loadError ? <Notice tone="risk" action={<Btn onClick={onCancel}>Cancel</Btn>}>{loadError}</Notice>
          : (!sourceSessions || !directoryCases) ? <p role="status">Loading sessions and cases…</p> : (
          <OperationForm label="Save cohort" onCancel={onCancel} onSubmit={async (values) => {
            if (!sessions.length || !cases.length) throw new Error('Select at least one staffed session and one case.');
            const reason = field(values, 'definitionRef');
            const result = await api.post('/reports/cohorts', { body: {
              cohortKey: field(values, 'cohortKey'), definitionRef: reason,
              windowStart: field(values, 'windowStart'), windowEndExclusive: field(values, 'windowEnd'),
              analysisCutoff: field(values, 'analysisCutoff'),
              sessions: sessions.map((sessionId) => ({ sessionId, eligibility, reasonRef: reason })),
              cases: cases.map((caseId) => ({ caseId, eligibility, reasonRef: reason })),
            } });
            onSaved(result.cohortId);
          }}>
            <div className="form-row">
              <Field label="Cohort key" hint="Lowercase letters, digits and dashes."><input name="cohortKey" required pattern="[a-z0-9][a-z0-9\-]*" maxLength={80} /></Field>
              <Field label="Approved definition reference"><input name="definitionRef" required maxLength={200} /></Field>
              <Field label="Membership eligibility"><select value={eligibility} onChange={(e) => setEligibility(e.target.value as typeof eligibility)}>
                <option value="included">Included</option><option value="excluded">Excluded</option><option value="missing_evidence">Missing evidence</option>
              </select></Field>
            </div>
            <div className="form-row">
              <Field label="Window starts"><input name="windowStart" type="date" required /></Field>
              <Field label="Window ends (exclusive)"><input name="windowEnd" type="date" required /></Field>
              <ZonedTime label="Analysis cutoff" name="analysisCutoff" withSeconds />
            </div>
            <div className="cohort-options">
              <fieldset className="option-group">
                <legend>Staffed sessions <span>{sessions.length} selected</span></legend>
                {!sourceSessions.length ? <Empty title="No staffed sessions in the current window" /> : (
                  <div className="rows">{sourceSessions.map(s => (
                    <label key={s.sessionId} className="row"><input type="checkbox" checked={sessions.includes(s.sessionId)} onChange={() => toggle(sessions, setSessions, s.sessionId)} />
                      <span className="row-main"><strong>{s.sessionRef} · {s.roomRef}</strong><small>{dateTime(s.startsAt, zone)}</small></span></label>
                  ))}</div>
                )}
              </fieldset>
              <fieldset className="option-group">
                <legend>Cases <span>{cases.length} selected</span></legend>
                {!directoryCases.length ? <Empty title="No visible cases" /> : (
                  <div className="rows">{directoryCases.map(c => (
                    <label key={c.id} className="row"><input type="checkbox" checked={cases.includes(c.id)} onChange={() => toggle(cases, setCases, c.id)} />
                      <span className="row-main"><strong>{c.label}</strong><small>{sentence(c.priority)} · waiting since {c.waitingSince.slice(0, 10)}</small></span></label>
                  ))}</div>
                )}
              </fieldset>
            </div>
            <p className="foot">Times show in {zone}. Select at least one session and one case.</p>
          </OperationForm>
        )}
      </Card>
    </Section>
  );
}

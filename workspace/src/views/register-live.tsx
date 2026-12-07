// The theatre register records what actually happened to each operation, from the hospital's
// register. Reports and finance build on these entries. A cohort freezes which sessions and
// cases a pilot report compares.
import { useState } from 'react';
import type { WorkspaceAPI } from '../data/api';
import { caseOutcomePath, type CaseOutcomes } from '../data/finance';
import { useStore } from '../data/store';
import { Btn, Card, Empty, Field, Notice, PageHead, Pill, Section } from '../ui/ui';
import { recordWitness, useWitnessSources, WitnessFields } from './finance';
import { dateTime, field, OperationForm, sentence, ZonedTime } from './operation-ui';

export function LiveRegister() {
  const { api, state } = useStore();
  const sources = useWitnessSources(api!);
  const [caseId, setCaseId] = useState('');
  const [record, setRecord] = useState<CaseOutcomes>();
  const [saved, setSaved] = useState('');
  // The current revision being corrected, if any. A correction keeps the register operation reference.
  const [correcting, setCorrecting] = useState<NonNullable<CaseOutcomes['register']>[number]>();
  const cases = Object.values(state.cases).filter((c) => c.slot).sort((a, b) => (a.label ?? '').localeCompare(b.label ?? ''));
  const chosen = state.cases[caseId];
  const load = async (id: string) => {
    setRecord(undefined);
    if (id) setRecord(await api!.get<CaseOutcomes>(caseOutcomePath(id)));
  };
  return (
    <>
      <PageHead title="Theatre register" sub="Record each operation’s outcome from the hospital register. Reports and finance reconciliation use these entries." />
      {saved && <Notice tone="ok" icon="check">{saved}</Notice>}
      <Card>
        <Field label="Booked case">
          <select value={caseId} onChange={(e) => { setCaseId(e.target.value); setSaved(''); setCorrecting(undefined); void load(e.target.value); }}>
            <option value="">Choose a case on a published list</option>
            {cases.map((c) => <option key={c.id} value={c.id}>{c.label} · {c.eye} eye · {sentence(c.procedure.toLowerCase())}</option>)}
          </select>
        </Field>
      </Card>
      {chosen && record && <>
        <Section title="Recorded outcomes">
          {record.register?.length ? <div className="rows">{record.register.map((entry) => (
            <div key={entry.registerRevisionId} className="row">
              <span className="row-main"><strong className="num">{entry.operationRef}</strong>
                <small>{dateTime(entry.happenedAt, api!.session.timeZone)}{entry.revision > 1 && ` · corrected, revision ${entry.revision}`}</small></span>
              <Pill tone={entry.disposition === 'completed' ? 'ok' : 'plain'}>{sentence(entry.disposition)}</Pill>
              {!correcting && <Btn size="sm" variant="ghost" onClick={() => { setSaved(''); setCorrecting(entry); }}>Correct</Btn>}
            </div>
          ))}</div> : <Empty title="No outcome recorded for this case" />}
        </Section>
        {(!record.register?.length || correcting) && sources && (sources.length === 0
          ? <Notice tone="warn">Your account cannot record register evidence against any source.</Notice>
          : <Card><OperationForm key={correcting?.registerRevisionId ?? 'new'} label={correcting ? 'Record correction' : 'Record outcome'}
            onCancel={correcting && (() => setCorrecting(undefined))} onSubmit={async (values) => {
            const observation = await recordWitness(api!, field(values, 'sourceId') || sources[0].sourceId, 'register', values);
            await api!.post(caseOutcomePath(chosen.id), {
              kind: 'register',
              register: {
                sourceObservationId: observation, operationRef: correcting?.operationRef ?? field(values, 'operationRef'), sessionId: chosen.slot!.sessionId,
                ...(correcting && { previousRevisionId: correcting.registerRevisionId }),
                ...(chosen.bookingId && { bookingId: chosen.bookingId }),
                procedureCode: chosen.procedure, side: chosen.eye.toLowerCase(), disposition: field(values, 'disposition'),
                happenedAt: field(values, 'happenedAt'),
              },
            }, record.caseVersion);
            setSaved(correcting ? `Correction recorded for ${chosen.label}.` : `Outcome recorded for ${chosen.label}.`);
            setCorrecting(undefined);
            await load(chosen.id);
          }}>
            <div className="form-row">
              <Field label="Outcome"><select name="disposition" required defaultValue={correcting?.disposition ?? 'completed'}>
                <option value="completed">Completed</option><option value="cancelled">Cancelled</option><option value="deferred">Deferred</option>
                {correcting && <option value="voided">Voided: recorded in error</option>}
              </select></Field>
              {!correcting && <Field label="Register operation reference"><input name="operationRef" required maxLength={200} /></Field>}
              <ZonedTime label="Happened at" name="happenedAt" defaultValue={correcting?.happenedAt} />
            </div>
            <p className="body-sm">{correcting ? `Replaces the current entry for ${correcting.operationRef}. The earlier revision stays in the audit history. ` : ''}Procedure {sentence(chosen.procedure).toLowerCase()}, {chosen.eye.toLowerCase()} eye, in the booked session. Correct the case first if the register differs.</p>
            <WitnessFields sources={sources} what="Register record" />
          </OperationForm></Card>)}
      </>}
    </>
  );
}

/** Define a reporting cohort from the sessions and cases this account can see. */
export function CohortForm({ api, onSaved }: { api: WorkspaceAPI; onSaved: () => void }) {
  const { state } = useStore();
  const [open, setOpen] = useState(false);
  const [sessions, setSessions] = useState<string[]>([]);
  const [cases, setCases] = useState<string[]>([]);
  const toggle = (list: string[], set: (next: string[]) => void, id: string) => set(list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  if (!state.sessions.length) return null;
  if (!open) return <div className="actions"><Btn icon="plus" onClick={() => setOpen(true)}>Define a cohort</Btn></div>;
  const zone = api.session.timeZone;
  return (
    <Section title="Define a reporting cohort" note="Approved before analysis. Membership cannot be edited afterwards.">
      <Card><OperationForm label="Save cohort" onCancel={() => setOpen(false)} onSubmit={async (values) => {
        const reason = field(values, 'definitionRef');
        await api.post('/reports/cohorts', {
          cohortKey: field(values, 'cohortKey'), definitionRef: reason,
          windowStart: field(values, 'windowStart'), windowEndExclusive: field(values, 'windowEnd'),
          analysisCutoff: field(values, 'analysisCutoff'),
          sessions: sessions.map((sessionId) => ({ sessionId, eligibility: 'included', reasonRef: reason })),
          cases: cases.map((caseId) => ({ caseId, eligibility: 'included', reasonRef: reason })),
        });
        setOpen(false);
        onSaved();
      }}>
        <div className="form-row">
          <Field label="Cohort key" hint="Lowercase letters, digits and dashes."><input name="cohortKey" required pattern="[a-z0-9][a-z0-9-]*" maxLength={80} /></Field>
          <Field label="Approved definition reference"><input name="definitionRef" required maxLength={200} /></Field>
        </div>
        <div className="form-row">
          <Field label="Window starts"><input name="windowStart" type="date" required /></Field>
          <Field label="Window ends (exclusive)"><input name="windowEnd" type="date" required /></Field>
          <ZonedTime label="Analysis cutoff" name="analysisCutoff" />
        </div>
        <Field label={`Staffed sessions (${sessions.length})`}>
          <div className="rows">{state.sessions.map((s) => (
            <label key={s.id} className="row"><input type="checkbox" checked={sessions.includes(s.id)} onChange={() => toggle(sessions, setSessions, s.id)} />
              <span className="row-main"><strong>{s.theatre}</strong><small>{dateTime(new Date(Date.UTC(2026, 2, 13) + s.start * 60000).toISOString(), 'UTC')}</small></span></label>
          ))}</div>
        </Field>
        <Field label={`Cases (${cases.length})`}>
          <div className="rows">{Object.values(state.cases).map((c) => (
            <label key={c.id} className="row"><input type="checkbox" checked={cases.includes(c.id)} onChange={() => toggle(cases, setCases, c.id)} />
              <span className="row-main"><strong>{c.label}</strong><small>{c.priority} · waiting since {c.waitingSince}</small></span></label>
          ))}</div>
        </Field>
        <p className="foot">Times show in {zone}. Every selected member is recorded as included with the definition reference as its reason.</p>
      </OperationForm></Card>
    </Section>
  );
}

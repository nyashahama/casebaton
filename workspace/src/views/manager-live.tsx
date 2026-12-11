// Duty roster, shift handover and priority reviews against the staff service.
import { useCallback, useEffect, useState } from 'react';
import type { ApiBody, ApiResult, WorkspaceAPI } from '../data/api';
import type { PriorityDeparture } from '../data/operations';
import { Link } from '../router';
import { useStore } from '../data/store';
import { useBase } from '../roles';
import { Btn, Card, Empty, Field, Icon, KV, Notice, PageHead, Pill, Section, Segmented } from '../ui/ui';
import { dateTime, useOperation } from './operation-ui';
import { zonedInstant, zonedLocal } from '../data/zoned';

type Roster = ApiResult<'get', '/duty'>;
type DutyCode = ApiBody<'/duty'>['dutyCode'];

const dutyNames: Record<string, [string, string]> = {
  duty_coordinator: ['Duty coordinator', 'Overdue work escalates here'],
  clinical_lead: ['Clinical lead', 'Clinical priority questions'],
  theatre_lead: ['Theatre lead', 'Releases and staffed time'],
  booker_on_call: ['Booker on call', 'Hospital booking changes'],
};

function useLoad<T>(load: () => Promise<T>) {
  const [value, setValue] = useState<T>();
  const [error, setError] = useState('');
  const reload = useCallback(() => {
    load().then((next) => { setValue(next); setError(''); },
      (failure: unknown) => setError(failure instanceof Error ? failure.message : 'This page could not be loaded.'));
  }, [load]);
  useEffect(reload, [reload]);
  return { value, error, reload };
}

// The facility wall-clock time 8 hours from now, on the hour, for the duty input.
function shiftEnd(timeZone: string) {
  return zonedLocal(Date.now() + 8 * 3600_000, timeZone).slice(0, 14) + '00';
}

export function LiveDuty({ api }: { api: WorkspaceAPI }) {
  const read = useCallback(() => api.get('/duty'), [api]);
  const { value: roster, error, reload } = useLoad(read);
  if (error) return <><PageHead title="Duty and handover" /><Notice tone="risk">{error}</Notice></>;
  if (!roster) return <><PageHead title="Duty and handover" /><p role="status">Loading the roster…</p></>;
  return (
    <>
      <PageHead title="Duty and handover" sub="Who holds each duty this shift, and what the next shift needs to know." />
      <div className="split">
        <div className="split-main">
          <Section title="Duty roster">
            <div className="rows">{roster.dutyCodes.map((code) =>
              <DutyRow key={code} api={api} code={code} roster={roster} onSaved={reload} />)}</div>
          </Section>
          <HandoverEditor key={roster.handover?.revision ?? 0} api={api} roster={roster} onSaved={reload} />
        </div>
        <aside className="split-side">
          <Card>
            <p className="body-sm"><Icon name="users" size={12} /> Hand over a single task from the <Link to="/manager/worklist">worklist</Link>. The roster names who takes escalations when no one else owns the work.</p>
          </Card>
        </aside>
      </div>
    </>
  );
}

function DutyRow({ api, code, roster, onSaved }: { api: WorkspaceAPI; code: DutyCode; roster: Roster; onSaved: () => void }) {
  const holder = roster.roster.find((h) => h.dutyCode === code);
  const [editing, setEditing] = useState(false);
  const [staffId, setStaffId] = useState(holder?.staffId ?? roster.staff[0]?.staffId ?? '');
  const [until, setUntil] = useState(() => shiftEnd(api.session.timeZone));
  const { busy, error, run } = useOperation();
  const [label, note] = dutyNames[code] ?? [code, ''];
  return (
    <div className="row duty-row">
      <span className="row-icon"><Icon name="users" size={14} /></span>
      <span className="row-main">
        <strong>{label}</strong>
        <small>{holder ? `${holder.name} until ${dateTime(holder.until, api.session.timeZone)}` : `Uncovered · ${note}`}</small>
        {error && <small className="risk-text">{error}</small>}
      </span>
      {roster.canManage && !editing && <Btn size="sm" onClick={() => {
        setStaffId(holder?.staffId ?? roster.staff[0]?.staffId ?? '');
        setUntil(shiftEnd(api.session.timeZone));
        setEditing(true);
      }}>{holder ? 'Change' : 'Assign'}</Btn>}
      {editing && <span className="duty-edit">
        <select aria-label={`${label} holder`} value={staffId} onChange={(e) => setStaffId(e.target.value)}>
          {roster.staff.map((p) => <option key={p.staffId} value={p.staffId}>{p.name}</option>)}
        </select>
        <input aria-label={`${label} until`} type="datetime-local" value={until} onChange={(e) => setUntil(e.target.value)} />
        <Btn size="sm" variant="primary" disabled={busy || !staffId || !until} onClick={() => void run(async () => {
          await api.post('/duty', { body: { dutyCode: code, staffId, until: zonedInstant(until, api.session.timeZone) } });
          setEditing(false);
          onSaved();
        })}>Save</Btn>
        <Btn size="sm" variant="ghost" onClick={() => setEditing(false)}>Cancel</Btn>
      </span>}
    </div>
  );
}

function HandoverEditor({ api, roster, onSaved }: { api: WorkspaceAPI; roster: Roster; onSaved: () => void }) {
  const saved = roster.handover;
  const [body, setBody] = useState(saved?.body ?? '');
  const { busy, error, run } = useOperation();
  return (
    <Section title="Handover note" note={saved ? `Saved by ${saved.writtenBy}, ${dateTime(saved.writtenAt, api.session.timeZone)}` : 'Nothing saved yet'}>
      {error && <Notice tone="risk">{error} <Btn size="sm" variant="ghost" onClick={onSaved}>Reload</Btn></Notice>}
      {roster.canManage ? <>
        <textarea className="handover" rows={6} maxLength={4000} value={body} onChange={(e) => setBody(e.target.value)}
          placeholder="What the next shift needs: uncertain moves, missing replies, people to call back." />
        <div className="actions">
          <Btn variant="primary" disabled={busy || body === (saved?.body ?? '')} onClick={() => void run(async () => {
            await api.post('/handover', { body: { body, baseRevision: saved?.revision ?? 0 } });
            onSaved();
          })}>{busy ? 'Saving…' : 'Save handover note'}</Btn>
          <span className="muted small">{body.length} / 4000</span>
        </div>
      </> : saved ? <Card><p className="handover-text">{saved.body}</p></Card> : <Empty title="No handover note" />}
    </Section>
  );
}

/** Link exact, unambiguous references from this user's visible case directory. */
function HandoverText({ body }: { body: string }) {
  const { state } = useStore();
  const base = useBase();
  const references = new Map<string, string | null>();
  for (const c of Object.values(state.cases)) {
    if (c.label) references.set(c.label, references.has(c.label) ? null : c.id);
  }
  return <p className="handover-text">{body.split(/([\s(),;!?]+)/).map((word, index) => {
    const label = references.has(word) ? word : word.replace(/[.:]+$/, '');
    const id = references.get(label);
    return id ? <span key={index}><Link to={`${base}/cases/${id}`}>{label}</Link>{word.slice(label.length)}</span> : word;
  })}</p>;
}

/** The latest handover, for a Today page. */
export function HandoverCard({ api }: { api: WorkspaceAPI }) {
  const read = useCallback(() => api.get('/duty'), [api]);
  const { value } = useLoad(read);
  if (!value?.handover && !value?.roster.length) return null;
  const note = value.handover;
  const coordinator = value.roster.find((holder) => holder.dutyCode === 'duty_coordinator');
  const zone = api.session.timeZone;
  const earlier = note && (zonedLocal(note.writtenAt, zone).slice(0, 10) < zonedLocal(Date.now(), zone).slice(0, 10)
    || (coordinator && Date.parse(note.writtenAt) < Date.parse(coordinator.assignedAt)));
  return (
    <Section title="Shift handover" note={value.handover ? `${value.handover.writtenBy}, ${dateTime(value.handover.writtenAt, api.session.timeZone)}` : undefined}>
      <Card>
        {earlier && <Pill tone="warn">Earlier handover</Pill>}
        {note && <HandoverText body={note.body} />}
        {value.roster.length > 0 && <KV items={value.roster.map((h) => [dutyNames[h.dutyCode]?.[0] ?? h.dutyCode, h.name])} />}
      </Card>
    </Section>
  );
}

export function LiveReviews({ api, role }: { api: WorkspaceAPI; role: 'manager' | 'clerk' }) {
  const [filter, setFilter] = useState<'open' | 'all'>('open');
  const read = useCallback(() => api.get('/priority-departures', { query: { state: filter } }), [api, filter]);
  const { value, error, reload } = useLoad(read);
  const zone = api.session.timeZone;
  return (
    <>
      <PageHead title="Priority reviews" sub={role === 'manager'
        ? 'Offering a time ahead of a higher-priority eligible patient needs a reason and a second person’s review.'
        : 'Your requests to offer an opening out of priority order, and the reviewer’s decision.'} />
      <div className="filters"><Segmented label="Show" value={filter} onChange={setFilter} options={[{ value: 'open', label: 'Awaiting review' }, { value: 'all', label: 'All' }]} /></div>
      {error && <Notice tone="risk">{error} <Btn size="sm" variant="ghost" onClick={reload}>Reload</Btn></Notice>}
      {!value ? <p role="status">Loading reviews…</p> : value.items.length === 0 ? <Empty title={filter === 'open' ? 'Nothing awaiting review' : 'No priority reviews yet'} /> : (
        <div className="stack">{value.items.map((d) => (
          <Card key={d.id}>
            <div className="review-head">
              <span className="num muted">{dateTime(d.requestedAt, zone)}</span>
              <Pill tone={!d.decision ? 'warn' : d.decision === 'approved' ? 'ok' : 'plain'}>
                {!d.decision ? 'To review' : d.decision === 'approved' ? (d.offerId ? 'Approved · offer made' : 'Approved') : 'Declined'}
              </Pill>
            </div>
            <KV items={[
              ['Opening', d.openingStart ? dateTime(d.openingStart, zone) : d.openingId],
              ['Patient', `${d.caseLabel} · ${d.priority}`],
              ['Requested by', d.requestedBy],
              ['Reason', d.reason],
              ...(d.decision ? [['Decided by', `${d.decidedBy}${d.decisionNote ? ` · ${d.decisionNote}` : ''}`] as [string, string]] : []),
            ]} />
            {!d.decision && value.canReview && <Decide api={api} departure={d} onSaved={reload} />}
            {role === 'clerk' && d.decision === 'approved' && !d.offerId && <Link to={`/clerk/openings/${d.openingId}`} className="small">Open the opening to make the offer</Link>}
          </Card>
        ))}</div>
      )}
    </>
  );
}

function Decide({ api, departure, onSaved }: { api: WorkspaceAPI; departure: PriorityDeparture; onSaved: () => void }) {
  const [note, setNote] = useState('');
  const { busy, error, run } = useOperation();
  const mine = departure.requestedById === api.session.staffId;
  const decide = (decision: 'approved' | 'declined') => run(async () => {
    await api.post('/priority-departures/{departure}/decisions', { path: { departure: departure.id }, body: { decision, note }, version: departure.version });
    onSaved();
  });
  if (mine) return <p className="muted small">You made this request. Another reviewer must decide.</p>;
  return (
    <>
      {error && <Notice tone="risk">{error} <Btn size="sm" variant="ghost" onClick={onSaved}>Reload</Btn></Notice>}
      <div className="review-act">
        <Field label="Review note"><input value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} placeholder="Required to decline" /></Field>
        <Btn variant="primary" disabled={busy} onClick={() => void decide('approved')}>Approve</Btn>
        <Btn disabled={busy || !note.trim()} onClick={() => void decide('declined')}>Decline</Btn>
      </div>
    </>
  );
}

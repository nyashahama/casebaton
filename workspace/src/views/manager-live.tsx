// Duty roster, shift handover and priority reviews against the staff service.
import { useCallback, useEffect, useRef, useState } from 'react';
import { isUncertainReply, type ApiBody, type ApiResult, type WorkspaceAPI } from '../data/api';
import type { PriorityDeparture } from '../data/operations';
import { Link, useSearch } from '../router';
import { useStore } from '../data/store';
import { when } from '../data/time';
import { useBase } from '../roles';
import { Btn, Card, Empty, Field, Icon, KV, Notice, PageHead, Pill, Section, Segmented } from '../ui/ui';
import { dateTime, useOperation } from './operation-ui';
import { zonedInstant, zonedLocal } from '../data/zoned';

type Roster = ApiResult<'get', '/duty'>;
type DutyCode = ApiBody<'/duty'>['dutyCode'];

export const dutyNames: Record<string, [string, string]> = {
  duty_coordinator: ['Duty coordinator', 'Overdue work escalates here'],
  clinical_lead: ['Clinical lead', 'Clinical priority questions'],
  theatre_lead: ['Theatre lead', 'Releases and staffed time'],
  booker_on_call: ['Booker on call', 'Hospital booking changes'],
};

function useLoad<T>(load: () => Promise<T>) {
  const [value, setValue] = useState<T>();
  const [error, setError] = useState('');
  const version = useRef(0);
  const reload = useCallback(() => {
    const current = ++version.current;
    setError('');
    void load().then(next => {
      if (current === version.current) setValue(next);
    }, (failure: unknown) => {
      if (current !== version.current) return;
      setValue(undefined);
      setError(failure instanceof Error ? failure.message : 'This page could not be loaded.');
    });
  }, [load]);
  useEffect(() => {
    setValue(undefined);
    reload();
    return () => { version.current++; };
  }, [reload]);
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
      <PageHead title="Duty and handover" sub="Check cover for this shift and leave a note for the next team." />
      <div className="split">
        <div className="split-main">
          <Section title="Duty roster">
            <div className="rows">{roster.dutyCodes.map((code) =>
              <DutyRow key={code} api={api} code={code} roster={roster} onSaved={reload} />)}</div>
          </Section>
          <HandoverEditor key={roster.handover?.revision ?? 0} api={api} roster={roster} onSaved={reload} />
        </div>
        <aside className="split-side">
          <Section title="Shift cover">
            <Card className="duty-summary">
              <strong>{roster.dutyCodes.filter(code => roster.roster.some(item => item.dutyCode === code)).length} of {roster.dutyCodes.length} duties covered</strong>
              <p className="body-sm">The roster sets who receives escalations. Hand over individual tasks from the worklist.</p>
              <Link className="sec-link" to="/manager/worklist">Open worklist <Icon name="chevron" size={14} /></Link>
            </Card>
          </Section>
        </aside>
      </div>
    </>
  );
}

function DutyRow({ api, code, roster, onSaved }: { api: WorkspaceAPI; code: DutyCode; roster: Roster; onSaved: () => void }) {
  const holder = roster.roster.find((h) => h.dutyCode === code);
  const [editing, setEditing] = useState(false);
  const [staffId, setStaffId] = useState('');
  const [until, setUntil] = useState(() => shiftEnd(api.session.timeZone));
  const { busy, error, run } = useOperation();
  const [label, note] = dutyNames[code] ?? [code, ''];
  return (
    <div className="row duty-row">
      <span className="row-icon"><Icon name="users" size={14} /></span>
      <span className="row-main">
        <strong>{label}</strong>
        <small>{holder ? `${holder.name} until ${dateTime(holder.until, api.session.timeZone)}` : note}</small>
        {error && <small className="risk-text">{error}</small>}
      </span>
      {!holder && <Pill tone="warn">Uncovered</Pill>}
      {roster.canManage && !editing && <Btn size="sm" onClick={() => {
        setStaffId(holder?.staffId ?? '');
        setUntil(holder ? zonedLocal(holder.until, api.session.timeZone) : shiftEnd(api.session.timeZone));
        setEditing(true);
      }}>{holder ? 'Change' : 'Assign'}</Btn>}
      {editing && <div className="duty-edit">
        <Field label="On duty">
          <select aria-label={`${label} holder`} value={staffId} disabled={busy} onChange={(e) => setStaffId(e.target.value)}>
            <option value="" disabled>Choose staff member</option>
            {roster.staff.map((p) => <option key={p.staffId} value={p.staffId}>{p.name}</option>)}
          </select>
        </Field>
        <Field label={`Until · ${api.session.timeZone === 'Africa/Johannesburg' ? 'SAST' : api.session.timeZone}`}>
          <input aria-label={`${label} until`} type="datetime-local" value={until} disabled={busy} onChange={(e) => setUntil(e.target.value)} />
        </Field>
        <div className="actions">
          <Btn variant="primary" disabled={busy || !staffId || !until} onClick={() => void run(async () => {
            await api.post('/duty', { body: { dutyCode: code, staffId, until: zonedInstant(until, api.session.timeZone) } });
            setEditing(false);
            onSaved();
          })}>{busy ? 'Saving…' : 'Save'}</Btn>
          <Btn variant="ghost" disabled={busy} onClick={() => setEditing(false)}>Cancel</Btn>
        </div>
      </div>}
    </div>
  );
}

function HandoverEditor({ api, roster, onSaved }: { api: WorkspaceAPI; roster: Roster; onSaved: () => void }) {
  const saved = roster.handover;
  const [body, setBody] = useState(saved?.body ?? '');
  const [receipt, setReceipt] = useState<string>();
  const { busy, error, run } = useOperation();
  return (
    <Section title="Handover note" note={saved ? `Saved by ${saved.writtenBy}, ${dateTime(saved.writtenAt, api.session.timeZone)}` : 'Nothing saved yet'}>
      {error && <Notice tone="risk">{error} <Btn size="sm" variant="ghost" onClick={onSaved}>Reload</Btn></Notice>}
      {roster.canManage ? <>
        <textarea className="handover" aria-label="Shift handover" readOnly={busy || !!receipt} rows={6} maxLength={4000} value={body} onChange={(e) => setBody(e.target.value)}
          placeholder="What the next shift needs: uncertain moves, missing replies, people to call back." />
        {receipt && <Notice tone="warn">The handover reply was interrupted. Check the saved result before editing this note.</Notice>}
        <div className="actions">
          <Btn variant="primary" disabled={busy || body === (saved?.body ?? '')} onClick={() => void run(async () => {
            if (receipt) {
              await api.receipt('save_handover', receipt);
            } else {
              const key = crypto.randomUUID();
              try {
                await api.post('/handover', { key, body: { body, baseRevision: saved?.revision ?? 0 } });
              } catch (error) {
                if (!isUncertainReply(error)) throw error;
                setReceipt(key);
                return;
              }
            }
            onSaved();
          })}>{receipt ? busy ? 'Checking…' : 'Check saved result' : busy ? 'Saving…' : 'Save handover note'}</Btn>
          <span className="muted small">{body.length} / 4000</span>
        </div>
      </> : saved?.body.trim() ? <Card><p className="handover-text">{saved.body}</p></Card> : <Empty title="No handover note" />}
    </Section>
  );
}

/** Link exact, unambiguous references from this user's visible case directory. */
export function HandoverText({ body }: { body: string }) {
  const { state, api } = useStore();
  const base = useBase();
  if (!body.trim()) return <p className="muted">No handover note for this shift.</p>;
  const references = new Map<string, string | null>();
  for (const c of Object.values(state.cases)) {
    const label = api ? c.label : c.id;
    if (label) references.set(label, references.has(label) ? null : c.id);
  }
  const words = body.split(/([\s(),;!?]+)/);
  const labels = words.map(word => references.has(word) ? word : word.replace(/[.:]+$/, ''));
  // Only annotate an exact move reference. A case can have more than one move.
  const outcomes = state.moves.filter(move => labels.includes(move.id) &&
    (move.state === 'confirmed' || move.state === 'rejected'));
  return <>
    {outcomes.map(move => {
      const event = move.history.at(-1);
      return <Pill key={move.id} tone={move.state === 'confirmed' ? 'ok' : 'risk'}>
        {move.id} · {move.state === 'confirmed' ? 'Confirmed' : 'Rejected'}{event && ` ${when(event.at, state.clock)}`}
      </Pill>;
    })}
    <p className="handover-text">{words.map((word, index) => {
      const label = labels[index];
      const id = references.get(label);
      return id ? <span key={index}><Link rememberOrigin to={`${base}/cases/${id}`}>{label}</Link>{word.slice(label.length)}</span> : word;
    })}</p>
  </>;
}

/** The latest handover, for a Today page. */
/** The duty roster and latest handover note, reloaded on demand. */
export function useDuty(api: WorkspaceAPI) {
  const read = useCallback(() => api.get('/duty'), [api]);
  return useLoad(read);
}

/** A note written on an earlier day, or before the current duty coordinator took over. */
export function earlierHandover({ handover: note, roster }: Roster, zone: string) {
  const coordinator = roster.find((holder) => holder.dutyCode === 'duty_coordinator');
  return !!note && (zonedLocal(note.writtenAt, zone).slice(0, 10) < zonedLocal(Date.now(), zone).slice(0, 10)
    || (!!coordinator && Date.parse(note.writtenAt) < Date.parse(coordinator.assignedAt)));
}

export function HandoverCard({ api }: { api: WorkspaceAPI }) {
  const { value, error, reload } = useDuty(api);
  if (error) return <Notice tone="warn">Handover unavailable. {error} <Btn size="sm" onClick={reload}>Retry</Btn></Notice>;
  if (!value) return <p className="muted" role="status">Checking shift handover…</p>;
  if (!value.handover && !value.roster.length) return <p className="muted">No handover or duty assignments recorded yet.</p>;
  const note = value.handover;
  const earlier = earlierHandover(value, api.session.timeZone);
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
  const target = useSearch().get('review');
  const [filter, setFilter] = useState<'open' | 'all'>('open');
  const scope = target !== null ? 'all' : filter;
  const read = useCallback(() => api.get('/priority-departures', { query: { state: scope } }), [api, scope]);
  const { value, error, reload } = useLoad(read);
  const matches = value?.items.filter(item => target === null || item.id === target);
  const zone = api.session.timeZone;
  return (
    <>
      <PageHead title="Priority reviews" sub={role === 'manager'
        ? 'Offering a time ahead of a higher-priority eligible patient needs a reason and a second person’s review.'
        : 'Your requests to offer an opening out of priority order, and the reviewer’s decision.'} />
      {target !== null ? <Link className="link" to={`/${role}/reviews`}>Show all reviews</Link> :
      <div className="filters"><Segmented<'open' | 'all'> label="Show" value={filter} onChange={setFilter} options={[{ value: 'open', label: 'Awaiting review' }, { value: 'all', label: 'All' }]} /></div>}
      {error && <Notice tone="risk">{error} <Btn size="sm" variant="ghost" onClick={reload}>Reload</Btn></Notice>}
      {error ? null : !value || !matches ? <p role="status">Loading reviews…</p> : !matches.length
        ? <Empty icon="search" title={target !== null ? 'This priority review is no longer available' : filter === 'open' ? 'Nothing awaiting review' : 'No priority reviews yet'} /> : (
        <div className="stack">{matches.map((d) => (
          <Card key={d.id}>
            <div className="review-head">
              <span className="num muted">{dateTime(d.requestedAt, zone)}</span>
              <Pill tone={!d.decision ? 'warn' : d.decision === 'approved' ? 'ok' : 'plain'}>
                {!d.decision ? 'To review' : d.decision === 'approved' ? (d.offerId ? 'Approved · offer made' : 'Approved') : 'Declined'}
              </Pill>
            </div>
            <KV items={[
              ['Opening', d.openingStart ? dateTime(d.openingStart, zone) : 'Check the current opening'],
              ['Patient', `${d.caseLabel} · ${d.priority}`],
              ['Requested by', d.requestedBy],
              ['Reason', d.reason],
              ...(d.decision ? [['Decided by', `${d.decidedBy}${d.decisionNote ? ` · ${d.decisionNote}` : ''}`] as [string, string]] : []),
            ]} />
            {!d.decision && value.canReview && <Decide api={api} departure={d} onSaved={reload} />}
            {target !== null && d.decision && <Notice tone="info">{d.decision === 'approved' ? 'Priority review approved. The clerk must check eligibility again before offering.' : 'Priority review declined. The priority order stays in place.'}</Notice>}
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

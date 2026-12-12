// Site administration against the staff service: members, roles, invitations and the audit log.
// The service refuses changes to the administrator's own access, so those controls are hidden too.
import { useCallback, useEffect, useState } from 'react';
import type { ApiBody, ApiResult, WorkspaceAPI } from '../data/api';
import { filterAudit, type AuditFilters, type AuditRow } from '../data/audit';
import { Btn, Empty, Field, Icon, Modal, Notice, PageHead, Pill, Section, TableWrap } from '../ui/ui';
import { MemberFilters, useMemberFilter } from './member-filter';
import { dateTime, sentence, useOperation } from './operation-ui';
import '../styles/reporting.css';

type Directory = ApiResult<'get', '/members'>;
type Member = Directory['members'][number];
type AssignableRole = Directory['roles'][number];
type Invitation = Directory['invitations'][number];
type MembershipConfirmation =
  | { action: 'suspend' | 'restore'; member: Member }
  | { action: 'withdraw'; invitation: Invitation };

function practiceName(directory: Directory, id: string | null) {
  return id ? directory.practices.find((practice) => practice.id === id)?.reference ?? 'Practice identified in the access record' : null;
}

export const roleNames: Record<string, string> = {
  theatre_clerk: 'Theatre clerk', theatre_lead: 'Theatre manager', theatre_supervisor: 'Theatre supervisor',
  hospital_booker: 'Hospital booker', funding_liaison: 'Practice coordinator', surgeon: 'Surgeon',
  anaesthetist: 'Anaesthetist', pharmacy: 'Pharmacy and stock', finance_reviewer: 'Finance reviewer',
  report_reviewer: 'Report reviewer', register_reviewer: 'Register reviewer', source_reviewer: 'Source reviewer',
  site_administrator: 'Site administrator',
};
const roleName = (code: string) => roleNames[code] ?? code.replaceAll('_', ' ');
const initials = (text: string) => text.split(/[ .@_-]/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('');

function useDirectory(api: WorkspaceAPI) {
  const [directory, setDirectory] = useState<Directory>();
  const [error, setError] = useState('');
  const load = useCallback(() =>
    api.get('/members').then((value) => { setDirectory(value); setError(''); },
      (failure: unknown) => setError(failure instanceof Error ? failure.message : 'Members could not be loaded.')), [api]);
  useEffect(() => { void load(); }, [load]);
  return { directory, error, reload: load };
}

export function LiveMembers({ api }: { api: WorkspaceAPI }) {
  const { directory, error, reload } = useDirectory(api);
  const filter = useMemberFilter();
  const [editing, setEditing] = useState<string | null>(null);
  const [confirmation, confirm] = useState<MembershipConfirmation>();
  const [inviting, setInviting] = useState(false);
  const { busy, error: actionError, run } = useOperation();
  const act = (choice: MembershipConfirmation) => run(async () => {
    if (choice.action === 'withdraw') {
      await api.post('/invitations/{invitation}/withdrawals', { path: { invitation: choice.invitation.id }, body: {} });
    } else {
      await api.post('/members/{staff}/actions', { path: { staff: choice.member.staffId }, body: { action: choice.action } });
    }
    confirm(undefined);
    await reload();
  });
  if (error) return <><PageHead title="Members" /><Notice tone="risk">{error}</Notice></>;
  if (!directory) return <><PageHead title="Members" /><p role="status">Loading members…</p></>;
  const matches = directory.members.filter(m => filter.matches(m.name ?? m.subject, m.email ?? m.subject,
    ...m.roles.map(r => roleName(r.role))));
  const pending = directory.invitations.filter(i => filter.matches(i.name, i.email, roleName(i.role)));
  const members = matches.filter(m => filter.includes(m.status));
  const invitations = filter.includes('invited') ? pending : [];
  const editedMember = directory.members.find((member) => member.staffId === editing);
  return (
    <>
      <PageHead title="Members" sub="Who can sign in to this facility and which roles they hold. Administration gives no access to patient records."
        aside={<Btn variant="primary" icon="plus" onClick={() => setInviting(true)}>Invite member</Btn>} />
      <MemberFilters filter={filter} active={matches.filter(m => m.status === 'active').length} invited={pending.length}
        suspended={matches.filter(m => m.status === 'suspended').length} showing={members.length + invitations.length} />
      {!!members.length && <TableWrap>
        <table className="table">
          <thead><tr><th>Member</th><th>Roles at this facility</th><th>Status</th><th>Last signed in</th><th className="r">Actions</th></tr></thead>
          <tbody>
            {members.map((m) => {
              const self = m.staffId === directory.selfId;
              const roles = [...new Set(m.roles.map((r) => r.role))];
              return (
                <tr key={m.staffId}>
                  <td><span className="member"><span className="avatar">{initials(m.name ?? m.subject)}</span>
                    <span><strong>{m.name ?? m.subject}</strong><small>{m.email ?? m.subject}{self ? ' · you' : ''}</small></span></span></td>
                  <td><span className="caps">{roles.length ? roles.map((r) => <span key={r} className="cap">{roleName(r)}</span>) : <span className="muted">None</span>}</span></td>
                  <td><Pill tone={m.status === 'active' ? 'ok' : 'plain'}>{m.status === 'active' ? 'Active' : 'Suspended'}</Pill></td>
                  <td className="muted small">{m.lastActive ? dateTime(m.lastActive, api.session.timeZone) : 'Never'}</td>
                  <td className="cell-actions">
                    {!self && m.status === 'active' && <Btn size="sm" variant="ghost" disabled={busy} onClick={() => confirm({ action: 'suspend', member: m })}>Suspend</Btn>}
                    {!self && m.status === 'suspended' && <Btn size="sm" variant="ghost" disabled={busy} onClick={() => confirm({ action: 'restore', member: m })}>Restore</Btn>}
                    <Btn size="sm" onClick={() => setEditing(m.staffId)} disabled={busy}>Manage</Btn>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </TableWrap>}
      {invitations.length > 0 && <Section title="Open invitations" note="Accepted when the person first signs in with the invited email address">
        <div className="rows">{invitations.map((i) => (
          <div key={i.id} className="row">
            <span className="row-icon"><Icon name="inbox" size={14} /></span>
            <span className="row-main"><strong>{i.name} · {roleName(i.role)}</strong><small>{i.email}{i.practiceId && ` · Practice ${practiceName(directory, i.practiceId)}`} · expires {dateTime(i.expiresAt, api.session.timeZone)}</small></span>
            <Btn size="sm" variant="ghost" disabled={busy} onClick={() => confirm({ action: 'withdraw', invitation: i })}>Withdraw</Btn>
          </div>
        ))}</div>
      </Section>}
      <p className="foot"><Icon name="shield" size={12} />Grants are checked again on the server before every sensitive action. Suspending a member ends their sessions at once.</p>
      {editedMember && <ManageMember key={editedMember.staffId} api={api} directory={directory} member={editedMember} onClose={() => setEditing(null)} onSaved={reload} />}
      {confirmation && <ConfirmMembership choice={confirmation} busy={busy} error={actionError}
        onClose={() => { if (!busy) confirm(undefined); }} onConfirm={() => void act(confirmation)} />}
      {inviting && <InviteMember api={api} directory={directory} onClose={() => setInviting(false)} onSaved={reload} />}
    </>
  );
}

function ConfirmMembership({ choice, busy, error, onClose, onConfirm }: {
  choice: MembershipConfirmation;
  busy: boolean;
  error: string;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const name = choice.action === 'withdraw' ? choice.invitation.email : choice.member.name ?? choice.member.subject;
  const label = choice.action === 'withdraw' ? 'Withdraw invitation' : choice.action === 'suspend' ? 'Suspend access' : 'Restore access';
  const consequence = choice.action === 'withdraw'
    ? 'This invitation can no longer be accepted. You can send a new invitation if needed.'
    : choice.action === 'suspend'
      ? 'This ends the member’s current sessions and blocks sign-in at this facility until access is restored.'
      : 'This member can sign in again. Their current grants will apply.';
  return <Modal open onClose={onClose} title={label} footer={<>
    <span className="grow" /><Btn variant="ghost" disabled={busy} onClick={onClose}>Cancel</Btn>
    <Btn variant="primary" disabled={busy} onClick={onConfirm}>{label}</Btn>
  </>}>
    <p><strong>{name}</strong></p>
    <p>{consequence}</p>
    {error && <Notice tone="risk">{error}</Notice>}
  </Modal>;
}

function ManageMember({ api, directory, member, onClose, onSaved }: {
  api: WorkspaceAPI; directory: Directory; member: Member; onClose: () => void; onSaved: () => Promise<void>;
}) {
  const self = member.staffId === directory.selfId;
  const [name, setName] = useState(member.name ?? '');
  const [email, setEmail] = useState(member.email ?? '');
  const [role, setRole] = useState<AssignableRole | ''>('');
  const [practice, setPractice] = useState('');
  const [removing, setRemoving] = useState<string>();
  const [profileSaved, setProfileSaved] = useState(false);
  const { busy, error, run } = useOperation();
  const send = (body: ApiBody<'/members/{staff}/actions'>) => api.post('/members/{staff}/actions', { path: { staff: member.staffId }, body });
  const heldCodes = [...new Set(member.roles.map(({ role }) => role))];
  return (
    <Modal open onClose={onClose} wide title={`Manage ${member.name ?? member.subject}`} sub={`Signs in as ${member.subject}`}
      footer={<><span className="grow" /><Btn variant="ghost" onClick={onClose}>Close</Btn></>}>
      {error && <Notice tone="risk">{error}</Notice>}
      {profileSaved && <Notice tone="ok" icon="check">Profile saved.</Notice>}
      <Section title="Profile" note="Names and email are for display and staff notices. Sign-in uses the identity provider.">
        <div className="form-row member-profile">
          <Field label="Name"><input value={name} onChange={(e) => { setName(e.target.value); setProfileSaved(false); }} maxLength={120} /></Field>
          <Field label="Work email"><input type="email" value={email} onChange={(e) => { setEmail(e.target.value); setProfileSaved(false); }} maxLength={254} /></Field>
          <div className="field"><Btn variant="primary" disabled={busy || !name.trim()} onClick={() => void run(async () => {
            await send({ action: 'save_profile', name, email }); setProfileSaved(true); await onSaved();
          })}>Save profile</Btn></div>
        </div>
      </Section>
      <Section title="Current roles">
        <div className="rows reporting-list">{heldCodes.length ? heldCodes.map((code) => {
          const scopes = member.roles.filter((grant) => grant.role === code)
            .map((grant) => grant.practiceId ? `Practice ${practiceName(directory, grant.practiceId)}` : 'Facility role');
          return (
            <div key={code} className="row">
              <span className="row-main"><strong>{roleName(code)}</strong><small>{[...new Set(scopes)].join(' · ')}</small></span>
              {!self && <Btn size="sm" variant="ghost" disabled={busy || !!removing} onClick={() => setRemoving(code)}>Remove</Btn>}
            </div>
          );
        }) : <p className="reporting-explainer">No roles assigned.</p>}</div>
        {removing && <Notice tone="warn">
          <p>Remove {roleName(removing)} from {member.name ?? member.subject}? This revokes this role’s grants across its scopes. Grants from other roles still apply.</p>
          <div className="actions">
            <Btn disabled={busy} onClick={() => setRemoving(undefined)}>Cancel</Btn>
            <Btn variant="primary" disabled={busy} onClick={() => void run(async () => {
              await send({ action: 'remove_role', role: removing }); setRemoving(undefined); await onSaved();
            })}>Confirm removal</Btn>
          </div>
        </Notice>}
        {self ? <Notice tone="info">Administrators cannot change their own roles. Ask another administrator.</Notice> : <>
          <div className="form-row">
            <Field label="Add a role">
              <select value={role} onChange={(e) => {
                setRole(directory.roles.find((value) => value === e.target.value) ?? '');
                setPractice('');
              }}>
                <option value="">Choose a role</option>
                {directory.roles.filter((r) => !heldCodes.includes(r)).map((r) => <option key={r} value={r}>{roleName(r)}</option>)}
              </select>
            </Field>
            {role === 'funding_liaison' && <Field label="Practice">
              <select value={practice} onChange={(e) => setPractice(e.target.value)}>
                <option value="">Choose a practice</option>
                {directory.practices.map((p) => <option key={p.id} value={p.id}>{p.reference}</option>)}
              </select>
            </Field>}
            <div className="field"><Btn disabled={busy || !!removing || !role || (role === 'funding_liaison' && !practice)} onClick={() => void run(async () => {
              if (!role) return;
              await send({ action: 'assign_role', role, ...(role === 'funding_liaison' && { practiceId: practice }) });
              setRole(''); await onSaved();
            })}>Add role</Btn></div>
          </div>
          {role === 'site_administrator' && <Notice tone="warn">This role can manage membership and read the facility audit log.</Notice>}
          {heldCodes.includes('site_administrator') && heldCodes.some((r) => r !== 'site_administrator') &&
            <Notice tone="warn">This combines membership administration with operational access. Check this person needs both.</Notice>}
        </>}
      </Section>
      <Section title={member.status === 'active' ? 'Current grants' : 'Grants on restoration'}>
        {member.status === 'suspended' && <p className="reporting-explainer">This member is suspended. These grants apply if access is restored.</p>}
        {member.capabilities.length > 0
          ? <ul className="member-grants">{member.capabilities.map((capability) => <li key={capability}>{sentence(capability)}</li>)}</ul>
          : <p className="reporting-explainer">No grants listed for this member.</p>}
      </Section>
    </Modal>
  );
}

function InviteMember({ api, directory, onClose, onSaved }: { api: WorkspaceAPI; directory: Directory; onClose: () => void; onSaved: () => Promise<void> }) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<AssignableRole | ''>('');
  const [practice, setPractice] = useState('');
  const [queuedEmail, setQueuedEmail] = useState('');
  const { busy, error, run } = useOperation();
  const valid = role && name.trim().length >= 2 && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim()) && (role !== 'funding_liaison' || !!practice);
  return (
    <Modal open onClose={onClose} title="Invite a member" sub="The invitation is accepted when they sign in with this address through the hospital identity provider."
      footer={<><span className="grow" /><Btn variant="ghost" onClick={onClose}>{queuedEmail ? 'Done' : 'Cancel'}</Btn>
        {!queuedEmail && <Btn variant="primary" disabled={busy || !valid} onClick={() => void run(async () => {
          if (!role) return;
          await api.post('/invitations', { body: { name: name.trim(), email: email.trim(), role, ...(role === 'funding_liaison' && { practiceId: practice }) } });
          setQueuedEmail(email.trim()); await onSaved();
        })}>{busy ? 'Sending…' : 'Send invitation'}</Btn>}</>}>
      {error && <Notice tone="risk">{error}</Notice>}
      {queuedEmail ? <Notice tone="ok" icon="check">Invitation queued for {queuedEmail}.</Notice> : <>
        <div className="form-row">
          <Field label="Name"><input value={name} onChange={(e) => setName(e.target.value)} placeholder="As on their hospital identity" maxLength={120} /></Field>
          <Field label="Work email"><input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@hospital.example" maxLength={254} /></Field>
        </div>
        <div className="form-row">
          <Field label="Starting role">
            <select value={role} onChange={(e) => {
              setRole(directory.roles.find((value) => value === e.target.value) ?? '');
              setPractice('');
            }}>
              <option value="">Choose a role</option>
              {directory.roles.map((r) => <option key={r} value={r}>{roleName(r)}</option>)}
            </select>
          </Field>
          {role === 'funding_liaison' && <Field label="Practice">
            <select value={practice} onChange={(e) => setPractice(e.target.value)}>
              <option value="">Choose a practice</option>
              {directory.practices.map((p) => <option key={p.id} value={p.id}>{p.reference}</option>)}
            </select>
          </Field>}
        </div>
      </>}
      {role === 'site_administrator' && !queuedEmail && <Notice tone="warn">This role can manage membership and read the facility audit log.</Notice>}
    </Modal>
  );
}

const noFilters: AuditFilters = { staff: '', action: '', result: '', from: '', through: '', reference: '' };

function AuditEvent({ event, zone }: { event: AuditRow; zone: string }) {
  return <details className="audit-event reporting-details">
    <summary>
      <span className="audit-event-main">
        <strong>{sentence(event.action === 'read' ? `read_${event.objectKind}` : event.action)}</strong>
        <span>{event.name ?? event.subject}</span>
        <time dateTime={event.occurredAt}>{dateTime(event.occurredAt, zone)}</time>
      </span>
      <Pill tone={event.outcome === 'denied' ? 'risk' : 'plain'}>{sentence(event.outcome)}</Pill>
    </summary>
    <dl className="reporting-facts audit-event-detail">
      <div><dt>Object kind</dt><dd>{sentence(event.objectKind)}</dd></div>
      <div><dt>Object reference</dt><dd className="num">{event.objectRef || 'None recorded'}</dd></div>
      <div><dt>Purpose</dt><dd>{event.purpose ? sentence(event.purpose) : 'None recorded'}</dd></div>
      <div><dt>Sign-in identity</dt><dd>{event.subject}</dd></div>
      <div><dt>Event ID</dt><dd className="num">{event.id}</dd></div>
      <div><dt>Exact time (UTC)</dt><dd className="num">{event.occurredAt}</dd></div>
    </dl>
  </details>;
}

export function LiveAudit({ api }: { api: WorkspaceAPI }) {
  const [rows, setRows] = useState<AuditRow[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [filters, setFilters] = useState(noFilters);
  const { busy, error, run } = useOperation();
  const page = useCallback((cursor: string | null) => run(async () => {
    const result = await api.get('/audit', { query: { limit: 100, cursor: cursor ?? undefined } });
    setRows((current) => cursor ? [...current, ...result.items] : result.items);
    setNext(result.nextCursor);
    setLoaded(true);
  }), [api]);
  useEffect(() => { void page(null); }, [page]);
  const people = new Map<string, string>();
  for (const row of rows) {
    if (!people.has(row.staffId)) people.set(row.staffId, row.name ? `${row.name} · ${row.subject}` : row.subject);
  }
  const actions = [...new Set(rows.map((row) => row.action))].sort();
  const results = [...new Set(rows.map((row) => row.outcome))].sort();
  const zone = api.session.timeZone;
  const shown = filterAudit(rows, filters, zone);
  const update = (key: keyof AuditFilters, value: string) => setFilters((current) => ({ ...current, [key]: value }));
  const incompleteDates = filters.from && filters.through && filters.from > filters.through;
  return (
    <>
      <PageHead title="Audit log" sub="Review sign-ins, restricted reads, denials and commands at this facility."
        aside={<input className="list-search" aria-label="Find an audit event" type="search" autoComplete="off" spellCheck={false}
          value={filters.reference} onChange={event => update('reference', event.target.value)} placeholder="Object reference or event ID" />} />
      {error && <Notice tone="risk">{error}</Notice>}
      <div className="reporting-list audit-search">
        <div className="audit-filters">
          <Field label="Person">
            <select value={filters.staff} onChange={(e) => update('staff', e.target.value)}>
              <option value="">Everyone</option>
              {filters.staff && !people.has(filters.staff) && <option value={filters.staff}>Selected person</option>}
              {[...people].sort((a, b) => a[1].localeCompare(b[1])).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
            </select>
          </Field>
          <Field label="Action">
            <select value={filters.action} onChange={(e) => update('action', e.target.value)}>
              <option value="">All actions</option>
              {filters.action && !actions.includes(filters.action) && <option value={filters.action}>{sentence(filters.action)}</option>}
              {actions.map((action) => <option key={action} value={action}>{sentence(action)}</option>)}
            </select>
          </Field>
          <Field label="Result">
            <select value={filters.result} onChange={(e) => update('result', e.target.value)}>
              <option value="">All results</option>
              {filters.result && !results.includes(filters.result) && <option value={filters.result}>{sentence(filters.result)}</option>}
              {results.map((result) => <option key={result} value={result}>{sentence(result)}</option>)}
            </select>
          </Field>
          <Field label="Date from"><input type="date" value={filters.from} onChange={(e) => update('from', e.target.value)} /></Field>
          <Field label="Date through"><input type="date" value={filters.through} onChange={(e) => update('through', e.target.value)} /></Field>
        </div>
        <div className="audit-controls">
          <p className="reporting-explainer" role="status">
            {loaded ? `Showing ${shown.length} of ${rows.length} loaded events. ` : 'Loading audit events. '}
            {next && 'Load older entries to search further. '}
            Dates use facility time ({zone}).
          </p>
          <div className="actions">
            <Btn size="sm" variant="ghost" disabled={!Object.values(filters).some(Boolean)} onClick={() => setFilters(noFilters)}>Clear filters</Btn>
            <Btn size="sm" variant="ghost" icon="refresh" disabled={busy} onClick={() => void page(null)}>Refresh newest</Btn>
          </div>
        </div>
      </div>
      {incompleteDates ? <Notice tone="warn">Choose an end date on or after the start date.</Notice>
        : loaded && (shown.length === 0 ? <Empty title="No matching loaded events" />
          : <section className="audit-events reporting-list" aria-label="Audit events">
            <div className="audit-head" aria-hidden="true"><span>Action</span><span>Person</span><span>Facility time</span><span>Result</span></div>
            {shown.map((event) => <AuditEvent key={event.id} event={event} zone={zone} />)}
          </section>)}
      {next && <div className="actions"><Btn disabled={busy} onClick={() => void page(next)}>{busy ? 'Loading…' : 'Load older entries'}</Btn></div>}
    </>
  );
}

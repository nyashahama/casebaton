// Site administration against the staff service: members, roles, invitations and the audit log.
// The service refuses changes to the administrator's own access, so those controls are hidden too.
import { useCallback, useEffect, useState } from 'react';
import type { WorkspaceAPI } from '../data/api';
import { Btn, Card, Empty, Field, Icon, Modal, Notice, PageHead, Pill, Section, Stats } from '../ui/ui';
import { dateTime, useOperation } from './operation-ui';

type MemberRole = { role: string; practiceId: string | null };
type Member = {
  staffId: string; subject: string; name: string | null; email: string | null; status: 'active' | 'suspended';
  roles: MemberRole[]; capabilities: string[]; lastActive: string | null;
};
type Invitation = { id: string; email: string; name: string; role: string; practiceId: string | null; invitedAt: string; expiresAt: string };
type Directory = { members: Member[]; invitations: Invitation[]; practices: { id: string; reference: string }[]; roles: string[]; selfId: string };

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
  const load = useCallback(() => {
    api.get<Directory>('/members').then((value) => { setDirectory(value); setError(''); },
      (failure: unknown) => setError(failure instanceof Error ? failure.message : 'Members could not be loaded.'));
  }, [api]);
  useEffect(load, [load]);
  return { directory, error, reload: load };
}

export function LiveMembers({ api }: { api: WorkspaceAPI }) {
  const { directory, error, reload } = useDirectory(api);
  const [editing, setEditing] = useState<Member | null>(null);
  const [inviting, setInviting] = useState(false);
  const { busy, error: actionError, run } = useOperation();
  const act = (member: Member, body: Record<string, unknown>) => run(async () => {
    await api.post(`/members/${member.staffId}/actions`, body);
    reload();
  });
  if (error) return <><PageHead title="Members" /><Notice tone="risk">{error}</Notice></>;
  if (!directory) return <><PageHead title="Members" /><p role="status">Loading members…</p></>;
  const { members, invitations } = directory;
  return (
    <>
      <PageHead title="Members" sub="Who can sign in to this facility and which roles they hold. Administration gives no access to patient records."
        aside={<Btn variant="primary" icon="plus" onClick={() => setInviting(true)}>Invite member</Btn>} />
      <Stats items={[
        { label: 'Active', value: members.filter((m) => m.status === 'active').length, tone: 'ok' },
        { label: 'Invited', value: invitations.length },
        { label: 'Suspended', value: members.filter((m) => m.status === 'suspended').length },
      ]} />
      {actionError && <Notice tone="risk">{actionError}</Notice>}
      <div className="table-wrap">
        <table className="table">
          <thead><tr><th>Member</th><th>Roles at this facility</th><th>Status</th><th>Last signed in</th><th /></tr></thead>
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
                    <Btn size="sm" onClick={() => setEditing(m)} disabled={busy}>Manage</Btn>
                    {!self && m.status === 'active' && <Btn size="sm" variant="ghost" disabled={busy} onClick={() => void act(m, { action: 'suspend' })}>Suspend</Btn>}
                    {!self && m.status === 'suspended' && <Btn size="sm" variant="ghost" disabled={busy} onClick={() => void act(m, { action: 'restore' })}>Restore</Btn>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {invitations.length > 0 && <Section title="Open invitations" note="Accepted when the person first signs in with the invited email address">
        <div className="rows">{invitations.map((i) => (
          <div key={i.id} className="row">
            <span className="row-icon"><Icon name="inbox" size={14} /></span>
            <span className="row-main"><strong>{i.name} · {roleName(i.role)}</strong><small>{i.email} · expires {dateTime(i.expiresAt, api.session.timeZone)}</small></span>
            <Btn size="sm" variant="ghost" disabled={busy} onClick={() => void run(async () => { await api.post(`/invitations/${i.id}/withdrawals`, {}); reload(); })}>Withdraw</Btn>
          </div>
        ))}</div>
      </Section>}
      <p className="foot"><Icon name="shield" size={12} />Grants are checked again on the server before every sensitive action. Suspending a member ends their sessions at once.</p>
      {editing && <ManageMember api={api} directory={directory} member={editing} onClose={() => setEditing(null)} onSaved={reload} />}
      {inviting && <InviteMember api={api} directory={directory} onClose={() => setInviting(false)} onSaved={reload} />}
    </>
  );
}

function ManageMember({ api, directory, member, onClose, onSaved }: {
  api: WorkspaceAPI; directory: Directory; member: Member; onClose: () => void; onSaved: () => void;
}) {
  const self = member.staffId === directory.selfId;
  const [name, setName] = useState(member.name ?? '');
  const [email, setEmail] = useState(member.email ?? '');
  const [role, setRole] = useState('');
  const [practice, setPractice] = useState(directory.practices[0]?.id ?? '');
  const [held, setHeld] = useState(() => member.roles);
  const [profileSaved, setProfileSaved] = useState(false);
  const { busy, error, run } = useOperation();
  const send = (body: Record<string, unknown>) => api.post(`/members/${member.staffId}/actions`, body);
  const heldCodes = [...new Set(held.map((r) => r.role))];
  const practiceLabel = (id: string | null) => id ? directory.practices.find((p) => p.id === id)?.reference ?? id.slice(0, 8) : null;
  return (
    <Modal open onClose={onClose} wide title={`Manage ${member.name ?? member.subject}`} sub={`Signs in as ${member.subject}`}
      footer={<><span className="grow" /><Btn variant="ghost" onClick={onClose}>Close</Btn></>}>
      {error && <Notice tone="risk">{error}</Notice>}
      {profileSaved && <Notice tone="ok" icon="check">Profile saved.</Notice>}
      <Section title="Profile" note="Names and email are for display and staff notices. Sign-in uses the identity provider.">
        <div className="form-row">
          <Field label="Name"><input value={name} onChange={(e) => { setName(e.target.value); setProfileSaved(false); }} maxLength={120} /></Field>
          <Field label="Work email"><input type="email" value={email} onChange={(e) => { setEmail(e.target.value); setProfileSaved(false); }} maxLength={254} /></Field>
          <div className="field"><Btn variant="primary" disabled={busy || !name.trim()} onClick={() => void run(async () => {
            await send({ action: 'save_profile', name, email }); setProfileSaved(true); onSaved();
          })}>Save profile</Btn></div>
        </div>
      </Section>
      <Section title="Roles">
        {self ? <Notice tone="info">Administrators cannot change their own roles. Ask another administrator.</Notice> : <>
          <div className="rows">{heldCodes.length ? heldCodes.map((r) => {
            const pRef = practiceLabel(held.find((x) => x.role === r)?.practiceId ?? null);
            return (
              <div key={r} className="row">
                <span className="row-main"><strong>{roleName(r)}</strong>{pRef && <small>Practice {pRef}</small>}</span>
                <Btn size="sm" variant="ghost" disabled={busy} onClick={() => void run(async () => {
                  await send({ action: 'remove_role', role: r }); setHeld(held.filter((x) => x.role !== r)); onSaved();
                })}>Remove</Btn>
              </div>
            );
          }) : <p className="muted small">No roles. This member can sign in but sees no workspace.</p>}</div>
          <div className="form-row">
            <Field label="Add a role">
              <select value={role} onChange={(e) => setRole(e.target.value)}>
                <option value="">Choose a role</option>
                {directory.roles.filter((r) => !heldCodes.includes(r)).map((r) => <option key={r} value={r}>{roleName(r)}</option>)}
              </select>
            </Field>
            {role === 'funding_liaison' && <Field label="Practice">
              <select value={practice} onChange={(e) => setPractice(e.target.value)}>
                {directory.practices.map((p) => <option key={p.id} value={p.id}>{p.reference}</option>)}
              </select>
            </Field>}
            <div className="field"><Btn disabled={busy || !role || (role === 'funding_liaison' && !practice)} onClick={() => void run(async () => {
              await send({ action: 'assign_role', role, ...(role === 'funding_liaison' && { practiceId: practice }) });
              setHeld([...held, { role, practiceId: role === 'funding_liaison' ? practice : null }]); setRole(''); onSaved();
            })}>Add role</Btn></div>
          </div>
          {heldCodes.includes('site_administrator') && heldCodes.some((r) => r !== 'site_administrator') &&
            <Notice tone="warn">This combines membership administration with operational access. Check this person needs both.</Notice>}
        </>}
      </Section>
    </Modal>
  );
}

function InviteMember({ api, directory, onClose, onSaved }: { api: WorkspaceAPI; directory: Directory; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState('theatre_clerk');
  const [practice, setPractice] = useState(directory.practices[0]?.id ?? '');
  const [sent, setSent] = useState('');
  const { busy, error, run } = useOperation();
  const valid = name.trim().length >= 2 && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim()) && (role !== 'funding_liaison' || !!practice);
  return (
    <Modal open onClose={onClose} title="Invite a member" sub="We email a sign-in link. Access starts when they sign in with this address through the hospital identity provider."
      footer={<><span className="grow" /><Btn variant="ghost" onClick={onClose}>{sent ? 'Done' : 'Cancel'}</Btn>
        {!sent && <Btn variant="primary" disabled={busy || !valid} onClick={() => void run(async () => {
          await api.post('/invitations', { name: name.trim(), email: email.trim(), role, ...(role === 'funding_liaison' && { practiceId: practice }) });
          setSent(email.trim()); onSaved();
        })}>{busy ? 'Sending…' : 'Send invitation'}</Btn>}</>}>
      {error && <Notice tone="risk">{error}</Notice>}
      {sent ? <Notice tone="ok" icon="check">Invitation sent to {sent}.</Notice> : <>
        <div className="form-row">
          <Field label="Name"><input value={name} onChange={(e) => setName(e.target.value)} placeholder="As on their hospital identity" maxLength={120} /></Field>
          <Field label="Work email"><input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@hospital.example" maxLength={254} /></Field>
        </div>
        <div className="form-row">
          <Field label="Starting role">
            <select value={role} onChange={(e) => setRole(e.target.value)}>
              {directory.roles.map((r) => <option key={r} value={r}>{roleName(r)}</option>)}
            </select>
          </Field>
          {role === 'funding_liaison' && <Field label="Practice">
            <select value={practice} onChange={(e) => setPractice(e.target.value)}>
              {directory.practices.map((p) => <option key={p.id} value={p.id}>{p.reference}</option>)}
            </select>
          </Field>}
        </div>
      </>}
    </Modal>
  );
}

type AuditRow = {
  id: string; occurredAt: string; staffId: string; subject: string; name: string | null;
  purpose: string; action: string; objectKind: string; objectRef: string; outcome: string;
};

export function LiveAudit({ api }: { api: WorkspaceAPI }) {
  const [rows, setRows] = useState<AuditRow[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [who, setWho] = useState('all');
  const { busy, error, run } = useOperation();
  const page = useCallback((cursor: string | null) => run(async () => {
    const result = await api.get<{ items: AuditRow[]; nextCursor: string | null }>(`/audit?limit=100${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`);
    setRows((current) => cursor ? [...current, ...result.items] : result.items);
    setNext(result.nextCursor);
    setLoaded(true);
  }), [api]);
  useEffect(() => { void page(null); }, [page]);
  const people = [...new Set(rows.map((r) => r.name ?? r.subject))].sort();
  const shown = rows.filter((r) => who === 'all' || (r.name ?? r.subject) === who);
  return (
    <>
      <PageHead title="Audit log" sub="Every sign-in, restricted read, denial and command, newest first. Entries cannot be edited from the application." />
      {error && <Notice tone="risk">{error}</Notice>}
      <div className="filters">
        <select aria-label="Person" value={who} onChange={(e) => setWho(e.target.value)}>
          <option value="all">Everyone</option>
          {people.map((p) => <option key={p} value={p}>{p}</option>)}
        </select>
        <span className="muted small">{shown.length} entries loaded</span>
        <Btn size="sm" variant="ghost" icon="refresh" disabled={busy} onClick={() => void page(null)}>Refresh</Btn>
      </div>
      {!loaded ? <p role="status">Loading the audit log…</p> : shown.length === 0 ? <Empty title="No entries" /> : (
        <Card pad={false}>
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Time</th><th>Who</th><th>Action</th><th>Object</th><th>Outcome</th></tr></thead>
              <tbody>
                {shown.map((r) => (
                  <tr key={r.id}>
                    <td className="num">{dateTime(r.occurredAt, api.session.timeZone)}</td>
                    <td><strong>{r.name ?? r.subject}</strong><small className="cell-note">{r.purpose}</small></td>
                    <td>{r.action.replaceAll('_', ' ')}</td>
                    <td className="num"><span className="muted">{r.objectKind.replaceAll('_', ' ')}</span> {r.objectRef.length > 13 ? r.objectRef.slice(0, 8) + '…' : r.objectRef}</td>
                    <td><Pill tone={r.outcome === 'denied' ? 'risk' : r.outcome === 'allowed' || r.outcome === 'recorded' ? 'plain' : 'info'}>{r.outcome}</Pill></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
      {next && <div className="actions"><Btn disabled={busy} onClick={() => void page(next)}>{busy ? 'Loading…' : 'Load older entries'}</Btn></div>}
    </>
  );
}

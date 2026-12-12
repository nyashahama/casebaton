import { useEffect, useId, useRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { Dot, Pill } from '@site/components/ui';
import { Icon, type IconName } from './Icon';
import { Link } from '../router';
import { dueLabel, dueTone, when, ago } from '../data/time';
import type { Case, CaseEvent, ReqKind, ReqState, TaskState, Tone } from '../data/types';
import { useStore } from '../data/store';
import { pendingChange } from '../data/operations';
import { useBase } from '../roles';

export { Dot, Pill, Icon };

/* ---------- Tables ---------- */

/**
 * A data table that reads on any width. Each cell carries its column's header as data-label,
 * so on a phone the CSS shows every row as a stacked card with a label beside each value.
 */
export function TableWrap({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const wrap = ref.current;
    if (!wrap) return;
    const label = () => {
      const headers = [...wrap.querySelectorAll('thead th')].map((th) => th.textContent?.trim() ?? '');
      wrap.querySelectorAll('tbody tr').forEach((row) => {
        [...row.children].forEach((cell, i) => {
          // Empty states and button groups use the full width on a phone.
          if ((cell as HTMLTableCellElement).colSpan > 1 || cell.classList.contains('cell-actions')) return;
          if (headers[i] && cell.getAttribute('data-label') !== headers[i]) cell.setAttribute('data-label', headers[i]);
        });
      });
    };
    label();
    const observer = new MutationObserver(label);
    observer.observe(wrap, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, []);
  return <div ref={ref} className="table-wrap">{children}</div>;
}

/* ---------- Page structure ---------- */

export function PageHead({ title, sub, aside, back }: { title: ReactNode; sub?: ReactNode; aside?: ReactNode; back?: { to: string; label: string } }) {
  return (
    <header className="ph">
      {back && <Link to={back.to} back className="ph-back"><Icon name="back" size={13} />{back.label}</Link>}
      <div className="ph-row">
        <div className="ph-text">
          <h1 className="ph-title">{title}</h1>
          {sub && <p className="ph-sub">{sub}</p>}
        </div>
        {aside && <div className="ph-aside">{aside}</div>}
      </div>
    </header>
  );
}

export function Section({ title, note, aside, children, className = '' }: { title: ReactNode; note?: ReactNode; aside?: ReactNode; children: ReactNode; className?: string }) {
  const id = useId();
  return (
    <section className={`sec ${className}`} aria-labelledby={id}>
      <div className="sec-head">
        <h2 id={id} className="sec-title">{title}{note && <span className="sec-note">{note}</span>}</h2>
        {aside}
      </div>
      {children}
    </section>
  );
}

type Stat = {
  label: string; value: ReactNode; note?: ReactNode; tone?: Tone; to?: string;
  onSelect?: () => void; active?: boolean;
};

export function Stats({ items }: { items: Stat[] }) {
  return (
    <div className="stats">
      {items.map((s) => {
        const body = (
          <>
            <span className="stat-label">{s.tone && <Dot tone={s.tone} />}{s.label}</span>
            <span className="stat-value num">{s.value}</span>
            {s.note && <span className="stat-note">{s.note}</span>}
          </>
        );
        if (s.onSelect) return <button type="button" key={s.label} className="stat is-link" onClick={s.onSelect}
          aria-pressed={s.active} data-tone={s.tone}>{body}<Icon name={s.active ? 'check' : 'chevron'} size={15} /></button>;
        return s.to ? <Link key={s.label} to={s.to} className="stat is-link">{body}</Link> : <div key={s.label} className="stat">{body}</div>;
      })}
    </div>
  );
}

export function Card({ children, className = '', pad = true }: { children: ReactNode; className?: string; pad?: boolean }) {
  return <div className={`card ${pad ? 'card-pad' : ''} ${className}`}>{children}</div>;
}

export function Empty({ icon = 'inbox', title, children }: { icon?: IconName; title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <span className="empty-icon"><Icon name={icon} size={16} /></span>
      <p className="empty-title">{title}</p>
      {children && <p className="empty-body">{children}</p>}
    </div>
  );
}

export function UnavailablePage({ title, icon = 'search', children }: { title: string; icon?: IconName; children?: ReactNode }) {
  const base = useBase();
  return <div className="empty unavailable-page">
    <span className="empty-icon"><Icon name={icon} size={18} /></span>
    <h1>{title}</h1>
    <p className="empty-body">{children ?? 'Check the link or return to your workspace to find the latest records.'}</p>
    <Link className="b b-secondary" to={base}><Icon name="back" size={15} />Back to workspace</Link>
  </div>;
}

export function Notice({ tone = 'info', icon, children, action }: { tone?: Tone; icon?: IconName; children: ReactNode; action?: ReactNode }) {
  return (
    <div className={`notice notice-${tone}`} role={tone === 'risk' ? 'alert' : tone === 'ok' ? 'status' : undefined}>
      <Icon name={icon ?? (tone === 'ok' ? 'check' : 'alert')} size={14} />
      <div className="notice-body">{children}</div>
      {action}
    </div>
  );
}

/* ---------- Controls ---------- */

type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'secondary' | 'ghost' | 'danger'; size?: 'sm' | 'md'; icon?: IconName };

export function Btn({ variant = 'secondary', size = 'md', icon, children, className = '', type = 'button', ...rest }: BtnProps) {
  return (
    <button type={type} className={`b b-${variant} b-${size} ${className}`} {...rest}>
      {icon && <Icon name={icon} size={13} />}
      {children}
    </button>
  );
}

export function LinkBtn({ to, variant = 'secondary', size = 'md', icon, children }: { to: string; variant?: BtnProps['variant']; size?: 'sm' | 'md'; icon?: IconName; children: ReactNode }) {
  return <Link to={to} className={`b b-${variant} b-${size}`}>{icon && <Icon name={icon} size={13} />}{children}</Link>;
}

export function Segmented<T extends string>({ value, options, onChange, label, className = 'seg' }: {
  value: T; options: { value: T; label: ReactNode; name?: string; count?: number }[];
  onChange: (v: T) => void; label: string; className?: string;
}) {
  return (
    <div className={className} role="radiogroup" aria-label={label} onKeyDown={event => {
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      const delta = event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : 0;
      if (!delta && event.key !== 'Home' && event.key !== 'End') return;
      const buttons = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('[role=radio]')];
      const index = buttons.indexOf(event.target as HTMLButtonElement);
      if (index === -1) return;
      event.preventDefault();
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 : (index + delta + buttons.length) % buttons.length;
      buttons[next].click();
      buttons[next].focus({ preventScroll: true });
    }}>
      {options.map((o, i) => (
        <button key={o.value} type="button" role="radio" aria-label={o.name} aria-checked={value === o.value}
          tabIndex={value === o.value || (!i && !options.some(item => item.value === value)) ? 0 : -1}
          className={value === o.value ? 'is-on' : ''} onClick={() => onChange(o.value)}>
          {o.label}{o.count !== undefined && <em className="num">{o.count}</em>}
        </button>
      ))}
    </div>
  );
}

export function Field({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      {children}
      {hint && <span className="field-hint">{hint}</span>}
    </label>
  );
}

export function Choice<T extends string>({ name, label, value, options, onChange }: {
  name: string;
  label: string;
  value: T | '';
  options: { value: T; label: string; note?: string; tone?: Tone }[];
  onChange: (v: T) => void;
}) {
  return (
    <div className="choices" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <label key={o.value} className={`choice ${value === o.value ? 'is-on' : ''}`}>
          <input type="radio" name={name} value={o.value} checked={value === o.value} onChange={() => onChange(o.value)} />
          <span className="choice-mark" aria-hidden="true" />
          <span className="choice-text"><strong>{o.label}</strong>{o.note && <small>{o.note}</small>}</span>
        </label>
      ))}
    </div>
  );
}

export function Check({ checked, onChange, children, disabled }: { checked: boolean; onChange: () => void; children: ReactNode; disabled?: boolean }) {
  return (
    <label className={`check ${checked ? 'is-on' : ''} ${disabled ? 'is-disabled' : ''}`}>
      <input type="checkbox" checked={checked} onChange={onChange} disabled={disabled} />
      <span className="check-box" aria-hidden="true"><Icon name="check" size={11} /></span>
      <span>{children}</span>
    </label>
  );
}

/* ---------- Dialog ---------- */

export function Modal({ open, onClose, title, sub, children, footer, wide }: { open: boolean; onClose: () => void; title: ReactNode; sub?: ReactNode; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog ref={ref} className={`modal ${wide ? 'modal-wide' : ''}`} aria-labelledby={id} onClose={onClose} onClick={(e) => { if (e.target === ref.current) onClose(); }}>
      {open && (
        <div className="modal-inner">
          <header className="modal-head">
            <div>
              <h2 id={id} className="modal-title">{title}</h2>
              {sub && <p className="modal-sub">{sub}</p>}
            </div>
            <button type="button" className="modal-x" onClick={onClose} aria-label="Close"><Icon name="x" size={14} /></button>
          </header>
          <div className="modal-body">{children}</div>
          {footer && <footer className="modal-foot">{footer}</footer>}
        </div>
      )}
    </dialog>
  );
}

/* ---------- Domain atoms ---------- */

export function Due({ due }: { due: number }) {
  const { state } = useStore();
  const tone = dueTone(due, state.clock);
  return <span className={`due due-${tone} num`} title={`Due ${when(due, state.clock)}`}>{dueLabel(due, state.clock)}</span>;
}

export function CaseRef({ c, link = true, masked }: { c: Case; link?: boolean; masked?: boolean }) {
  const base = useBase();
  const text = <><span className="ref">{c.label ?? c.id}</span>{!masked && c.initials && <> · {c.initials}</>}</>;
  return link ? <Link rememberOrigin to={`${base}/cases/${c.id}`} className="caseref">{text}</Link> : <span className="caseref">{text}</span>;
}

const reqLabel: Record<ReqKind, string> = { clinical: 'Clinical', anaesthesia: 'Anaesthesia', funding: 'Funding', lens: 'Lens', team: 'Team', patient: 'Patient' };
export const reqName = (k: ReqKind) => reqLabel[k];
const reqTone: Record<ReqState, Tone> = { verified: 'ok', needed: 'warn', recheck: 'warn', blocked: 'risk' };
const reqWord: Record<ReqState, string> = { verified: 'Verified', needed: 'Needs verification', recheck: 'Recheck', blocked: 'Blocked' };
export const reqStateTone = (s: ReqState) => reqTone[s];
export const reqStateWord = (s: ReqState) => reqWord[s];

export function Readiness({ c, only }: { c: Case; only?: ReqKind[] }) {
  const { state } = useStore();
  if (!only && c.contactHold) return <Pill tone="warn"><Icon name="lock" size={12} />Contact on hold</Pill>;
  if (!only && pendingChange(state, c.id)) return <Pill tone="warn"><Icon name="lock" size={12} />Move pending</Pill>;
  const relevant = only ? c.requirements.filter(r => only.includes(r.kind)) : c.requirements;
  if (!relevant.length) return <span className="muted small">Status unavailable</span>;
  const open = relevant.filter(r => r.state !== 'verified');
  if (c.label && !only) return <span className="muted small">{c.requirements.length ? `Funding: ${reqStateWord(c.requirements[0].state)}` : "Readiness unavailable"}</span>;
  if (open.length === 0) return <span className="ready-all"><Icon name="check" size={12} />{only?.length === 1 ? reqLabel[only[0]] : 'All'} verified</span>;
  return (
    <span className="ready-chips">
      {open.map((r) => (
        <span key={r.kind} className={`rchip rchip-${reqTone[r.state]}`} title={r.summary}>
          <Dot tone={reqTone[r.state]} />{reqLabel[r.kind]}<span className="sr-only">: {reqWord[r.state]}</span>
        </span>
      ))}
    </span>
  );
}

const taskTone: Record<TaskState, Tone> = { open: 'plain', in_progress: 'info', awaiting_evidence: 'warn', resolved: 'ok', withdrawn: 'plain' };
const taskWord: Record<TaskState, string> = { open: 'Open', in_progress: 'In progress', awaiting_evidence: 'Awaiting evidence', resolved: 'Resolved', withdrawn: 'Withdrawn' };
export function TaskStatePill({ state }: { state: TaskState }) {
  return <Pill tone={taskTone[state]}>{taskWord[state]}</Pill>;
}

export function Timeline({ items, now }: { items: CaseEvent[]; now: number }) {
  const sorted = [...items].sort((a, b) => b.at - a.at);
  return (
    <ol className="tl">
      {sorted.map((e, i) => (
        <li key={i}>
          <span className="tl-dot" aria-hidden="true" />
          <div>
            <p className="tl-what">{e.what}</p>
            <p className="tl-meta"><span>{e.who}</span><span className="num">{ago(e.at, now)}</span></p>
          </div>
        </li>
      ))}
    </ol>
  );
}

export function KV({ items }: { items: [string, ReactNode][] }) {
  return (
    <dl className="kv">
      {items.map(([k, v]) => (
        <div key={k}><dt>{k}</dt><dd>{v}</dd></div>
      ))}
    </dl>
  );
}

export function Toasts() {
  const { toasts } = useStore();
  return (
    <div className="toasts" role="status" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`toast toast-${t.tone}`}><Dot tone={t.tone} /><span>{t.text}</span></div>
      ))}
    </div>
  );
}

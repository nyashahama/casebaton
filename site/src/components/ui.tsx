import { useId, useState, type CSSProperties, type ReactNode } from 'react';

/* ---------- Mark ---------- */

// Two owners, one handoff: the case passes from the square behind to
// the square in front. Drawn on a 32 grid so it stays crisp at 16px.
export function Mark({ size = 20, className }: { size?: number; className?: string }) {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" focusable="false">
      <rect x="12" y="12" width="17" height="17" rx="4.5" fill="currentColor" opacity="0.38" />
      <rect x="3" y="3" width="17" height="17" rx="4.5" fill="currentColor" />
    </svg>
  );
}

export function Brand({ className = '' }: { className?: string }) {
  return (
    <a className={`brand ${className}`} href="/" aria-label="CaseBaton home">
      <Mark size={18} />
      <span>CaseBaton</span>
    </a>
  );
}

/* ---------- Buttons ---------- */

type ButtonProps = {
  href: string;
  children: ReactNode;
  variant?: 'dark' | 'glass' | 'light' | 'ghost';
  size?: 'sm' | 'md' | 'lg';
  arrow?: boolean;
  className?: string;
};

export function Button({ href, children, variant = 'dark', size = 'md', arrow, className = '' }: ButtonProps) {
  return (
    <a className={`btn btn-${variant} btn-${size} ${className}`} href={href}>
      <span>{children}</span>
      {arrow && <Arrow />}
    </a>
  );
}

export function Arrow({ size = 14 }: { size?: number }) {
  return (
    <svg className="arrow" width={size} height={size} viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <path d="M3.5 8h9M8.5 4l4 4-4 4" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/* ---------- Labels ---------- */

export function Pill({ children, tone = 'signal' }: { children: ReactNode; tone?: 'signal' | 'ok' | 'warn' | 'info' | 'risk' | 'plain' }) {
  return <span className={`pill pill-${tone}`}>{children}</span>;
}

export function Dot({ tone = 'ok' }: { tone?: 'ok' | 'warn' | 'info' | 'risk' | 'plain' | 'signal' }) {
  return <span className={`dot dot-${tone}`} aria-hidden="true" />;
}

/* ---------- Section heading ---------- */

type HeadProps = {
  id?: string;
  title: ReactNode;
  lede?: ReactNode;
  eyebrow?: ReactNode;
  align?: 'center' | 'split' | 'left';
  as?: 'h1' | 'h2';
  size?: 'h1' | 'h2';
};

export function Head({ id, title, lede, eyebrow, align = 'center', as: Tag = 'h2', size }: HeadProps) {
  return (
    <header className={`head head-${align}`} data-reveal>
      <div className="head-title">
        {eyebrow && <p className="eyebrow">{eyebrow}</p>}
        <Tag id={id} className={size ?? (Tag === 'h1' ? 'h1' : 'h2')}>{title}</Tag>
      </div>
      {lede && <p className="head-lede body">{lede}</p>}
    </header>
  );
}

/* ---------- FAQ ---------- */

export type FaqItem = { q: string; a: ReactNode };

export function Faq({ items }: { items: FaqItem[] }) {
  const [open, setOpen] = useState<number | null>(0);
  const base = useId();
  return (
    <div className="faq">
      {items.map((item, index) => {
        const isOpen = open === index;
        const panel = `${base}-p${index}`;
        const button = `${base}-b${index}`;
        return (
          <div className={`faq-item ${isOpen ? 'is-open' : ''}`} key={item.q}>
            <h3 className="faq-q">
              <button id={button} type="button" aria-expanded={isOpen} aria-controls={panel} onClick={() => setOpen(isOpen ? null : index)}>
                <span>{item.q}</span>
                <span className="faq-icon" aria-hidden="true" />
              </button>
            </h3>
            <div id={panel} role="region" aria-labelledby={button} className="faq-a" hidden={!isOpen}>
              <div className="faq-a-inner body">{item.a}</div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

/* ---------- Check list ---------- */

export function Checks({ items }: { items: ReactNode[] }) {
  return (
    <ul className="checks">
      {items.map((item, index) => (
        <li key={index}>
          <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 8.5l3 3 6-7" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
          <span>{item}</span>
        </li>
      ))}
    </ul>
  );
}

/** Stagger for [data-reveal] items. */
export const delay = (ms: number) => ({ '--delay': `${ms}ms` }) as CSSProperties;

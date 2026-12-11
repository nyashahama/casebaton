import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Icon, type IconName } from './Icon';
import { TheatreLight } from './Light';
import { Brand, Button } from './ui';
import { contactEmail } from '../contact';

const nav = [
  { href: '/product/', label: 'Product' },
  { href: '/security/', label: 'Security' },
  { href: '/pilot/', label: 'Pilot' },
  { href: '/notes/', label: 'Notes' },
];

function Nav({ current }: { current?: string }) {
  const [open, setOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { setOpen(false); toggle.current?.focus(); }
    };
    document.addEventListener('keydown', onKey);
    document.documentElement.classList.add('menu-open');
    return () => {
      document.removeEventListener('keydown', onKey);
      document.documentElement.classList.remove('menu-open');
    };
  }, [open]);

  return (
    <header className={`nav ${scrolled ? 'is-scrolled' : ''} ${open ? 'is-open' : ''}`}>
      <div className="nav-bar">
        <Brand />
        <nav className="nav-links" aria-label="Main">
          {nav.map((item) => (
            <a key={item.href} href={item.href} aria-current={current === item.href ? 'page' : undefined}>{item.label}</a>
          ))}
        </nav>
        <div className="nav-actions">
          <Button href="/#how-it-works" variant="glass" size="sm" className="nav-secondary">See how it works</Button>
          <Button href="/contact/" size="sm">Book a walkthrough</Button>
        </div>
        <button ref={toggle} type="button" className="nav-toggle" aria-expanded={open} aria-controls="mobile-nav" aria-label={open ? 'Close menu' : 'Open menu'} onClick={() => setOpen(!open)}>
          <span /><span />
        </button>
      </div>
      <div id="mobile-nav" className="nav-panel" hidden={!open}>
        <nav aria-label="Mobile">
          <a href="/">Home</a>
          {nav.map((item) => <a key={item.href} href={item.href} aria-current={current === item.href ? 'page' : undefined}>{item.label}</a>)}
          <a href="/contact/">Contact</a>
        </nav>
        <Button href="/contact/" size="lg" arrow>Book a walkthrough</Button>
      </div>
    </header>
  );
}

const footer: { title: string; icon: IconName; links: [string, string][] }[] = [
  { title: 'Product', icon: 'layers', links: [['/product/', 'Overview'], ['/#how-it-works', 'How it works'], ['/security/', 'Security']] },
  { title: 'Resources', icon: 'book', links: [['/notes/', 'Field notes'], ['/handbook.html', 'Design handbook'], ['/pilot/', 'Pilot programme']] },
  { title: 'Company', icon: 'building', links: [['/contact/', 'Contact'], ['/legal/privacy/', 'Privacy'], ['/legal/terms/', 'Terms']] },
];

function Footer() {
  return (
    <footer className="footer">
      <div className="wrap footer-grid">
        <div className="footer-brand">
          <Brand />
          <p className="small muted">Coordination software for elective theatre lists at South African private hospitals.</p>
          {contactEmail && <a className="small footer-email" href={`mailto:${contactEmail}`}>{contactEmail}</a>}
        </div>
        {footer.map((column) => (
          <nav key={column.title} className="footer-col" aria-label={column.title}>
            <p className="footer-title"><Icon name={column.icon} size={14} />{column.title}</p>
            <ul>
              {column.links.map(([href, label]) => <li key={href}><a href={href}>{label}</a></li>)}
            </ul>
          </nav>
        ))}
      </div>
      <div className="wrap footer-base micro">
        <p>Product screens show fictional case data.</p>
        <p className="muted">© 2026 CaseBaton</p>
      </div>
    </footer>
  );
}

export function FinalCta({
  title = <>Hand over the <span className="dim">next case.</span></>,
  body = 'See the workflow on a fictional theatre list, then talk through how your lists, bookings and funding work today.',
}: { title?: ReactNode; body?: string }) {
  return (
    <section className="final section" aria-labelledby="final-title">
      <TheatreLight variant="standby" />
      <div className="final-inner wrap">
        <h2 id="final-title" className="h2" data-reveal>{title}</h2>
        <p className="body final-body" data-reveal>{body}</p>
        <div className="final-actions" data-reveal>
          <Button href="/contact/" variant="light" arrow>Book a walkthrough</Button>
          <Button href="/pilot/" variant="glass">See the pilot stages</Button>
        </div>
      </div>
    </section>
  );
}

/** Reveal-on-scroll for every [data-reveal], plus the html.js switch. */
function useReveal() {
  useEffect(() => {
    const root = document.documentElement;
    root.classList.add('js');
    const items = [...document.querySelectorAll<HTMLElement>('[data-reveal]')];
    if (!('IntersectionObserver' in window)) { items.forEach((el) => el.classList.add('is-in')); return; }
    const io = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) { entry.target.classList.add('is-in'); io.unobserve(entry.target); }
      }
    }, { rootMargin: '0px 0px -8% 0px', threshold: 0.08 });
    items.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, []);
}

/** Review only: switch between the two type options. Remove once one is chosen. */
function TypeSwitch() {
  const [type, setType] = useState('inter');
  useEffect(() => { setType(document.documentElement.dataset.type === 'serif' ? 'serif' : 'inter'); }, []);
  const choose = (next: string) => {
    setType(next);
    if (next === 'serif') document.documentElement.dataset.type = 'serif';
    else delete document.documentElement.dataset.type;
    try { localStorage.setItem('cb-type', next); } catch { /* private mode */ }
  };
  return (
    <div className="type-switch" role="group" aria-label="Type option (review only)">
      <span>Type</span>
      {[['inter', 'A · Inter'], ['serif', 'B · Newsreader']].map(([id, label]) => (
        <button key={id} type="button" aria-pressed={type === id} onClick={() => choose(id)}>{label}</button>
      ))}
    </div>
  );
}

export function Page({ current, children, final = true }: { current?: string; children: ReactNode; final?: boolean }) {
  useReveal();
  return (
    <>
      <a className="skip" href="#main">Skip to content</a>
      <Nav current={current} />
      <main id="main" tabIndex={-1}>
        {children}
        {final && <FinalCta />}
      </main>
      <Footer />
      <TypeSwitch />
    </>
  );
}

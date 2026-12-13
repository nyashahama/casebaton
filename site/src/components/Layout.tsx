import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Icon, type IconName } from './Icon';
import { Brand, Button } from './ui';
import { contactEmail } from '../contact';

const nav = [
  { href: '/product/', label: 'Product' },
  { href: '/security/', label: 'Security' },
  { href: '/pilot/', label: 'Pilot programme' },
  { href: '/notes/', label: 'Field notes' },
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

  useLayoutEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { setOpen(false); toggle.current?.focus(); }
    };
    const desktop = window.matchMedia('(min-width: 901px)');
    const close = () => setOpen(false);
    desktop.addEventListener('change', close);
    document.addEventListener('keydown', onKey);
    const behindMenu = document.querySelectorAll<HTMLElement>('main, footer');
    behindMenu.forEach(el => { el.inert = true; });
    document.documentElement.classList.add('menu-open');
    return () => {
      desktop.removeEventListener('change', close);
      document.removeEventListener('keydown', onKey);
      behindMenu.forEach(el => { el.inert = false; });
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
          <Button href="/contact/" variant="glass" size="sm" arrow>Book a walkthrough</Button>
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
  { title: 'Resources', icon: 'book', links: [['/notes/', 'Field notes'], ['/handbook.html', 'Technical handbook'], ['/pilot/', 'Pilot programme']] },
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
  topic,
  title = <>Bring your team. <span className="dim">We’ll bring the list.</span></>,
  body = 'Walk through one cancellation in CaseBaton with fictional records. See who checks the booking, who calls the patient and how finance traces the payment.',
}: { title?: ReactNode; body?: string; topic?: 'security' | 'pilot' }) {
  return (
    <section className="final section" aria-labelledby="final-title">
      <div className="final-inner wrap">
        <h2 id="final-title" className="h2" data-reveal>{title}</h2>
        <p className="body final-body" data-reveal>{body}</p>
        <div className="final-actions" data-reveal>
          <Button href={topic ? `/contact/?topic=${topic}` : '/contact/'} variant="light" arrow>
            {topic === 'security' ? 'Request a security review' : topic === 'pilot' ? 'Discuss a pilot' : 'Book a walkthrough'}
          </Button>
          {topic === 'pilot'
            ? <Button href="/product/" variant="glass">Explore the product</Button>
            : <Button href="/pilot/" variant="glass">See the pilot stages</Button>}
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
    </>
  );
}

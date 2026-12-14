import MEDIA from './media.js';
import { h, Fragment } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { Brand, I, Link, demo, useQuery } from './ui.jsx';
import { departments } from './departments.js';

const groups = {
  Product: [
    ['Theatre workspace', 'Explore seven real screens', 'PanelTop', '/product/'],
    ['Booking changes', 'Check both dates', 'ArrowRightLeft', '/product/?view=handoff'],
    ['Theatre sessions', 'Follow an opening', 'CalendarClock', '/product/?view=sessions'],
    ['Register and payments', 'Trace a completed case', 'ReceiptText', '/product/?view=register'],
    ['Reporting', 'Review the cohort', 'ChartColumn', '/product/?view=report'],
    ['Audit history', 'Find the change', 'History', '/product/?view=audit'],
  ],
  Teams: departments.map(({ title, icon, roles }) => [
    title,
    ['Calls, bookings and practices', 'Surgeons, anaesthesia and stock', 'Finance and administration'][
      departments.findIndex((d) => d.title === title)
    ],
    icon,
    '/teams/' + roles[0] + '/',
  ]),
  Resources: [
    ['Security and privacy', 'Compare staff access', 'ShieldCheck', '/security/'],
    ['Field notes', 'Explore three examples', 'BookOpenText', '/notes/'],
    ['Capacity calculator', 'Estimate unfilled theatre time', 'Calculator', '/pilot/?view=time'],
  ],
};
function MenuItems({ name, close }) {
  return (
    <div class="nav-list">
      {groups[name].map(([label, sub, icon, href]) => (
        <a key={label} href={href} onClick={close}>
          <span>
            <I name={icon} size={20} />
          </span>
          <div>
            <b>{label}</b>
            <small>{sub}</small>
          </div>
        </a>
      ))}
    </div>
  );
}
export function Header({ watch, route }) {
  const mobile = useQuery('(max-width:899px)'),
    nav = useRef(null),
    menu = useRef(null),
    timer = useRef();
  const [active, set] = useState(''),
    [open, show] = useState(false),
    [down, scroll] = useState(false);
  const pinned = useRef(''),
    focusMenu = useRef('');
  const close = () => {
    set('');
    show(false);
    clearTimeout(timer.current);
    pinned.current = focusMenu.current = '';
  };
  const first = (name) => nav.current?.querySelector('#menu-' + name + ' a')?.focus();
  useLayoutEffect(() => {
    if (active && focusMenu.current === active) {
      first(active);
      focusMenu.current = '';
    }
  }, [active]);
  useEffect(() => {
    close();
  }, [route, mobile]);
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape' && nav.current?.contains(e.target)) {
        const btn = mobile
          ? menu.current
          : nav.current.querySelector('.nav-group>button[aria-expanded=true]');
        close();
        btn?.focus({ preventScroll: true });
      }
    };
    const outside = (e) => {
      if (!nav.current.contains(e.target)) close();
    };
    const sc = () => scroll(scrollY > 16);
    sc();
    window.addEventListener('scroll', sc, { passive: true });
    document.addEventListener('pointerdown', outside);
    document.addEventListener('focusin', outside);
    document.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('scroll', sc);
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('focusin', outside);
      document.removeEventListener('keydown', onKey);
      clearTimeout(timer.current);
    };
  }, [mobile]);
  const intent = (name) => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      if (!name && nav.current?.querySelector('.menu-panel :focus-visible')) return;
      if (pinned.current !== name) pinned.current = '';
      set(name);
    }, 120);
  };
  const tour = () => {
    const origin = mobile
      ? menu.current
      : nav.current?.querySelector('.nav-group>button[aria-expanded=true]');
    origin?.focus({ preventScroll: true });
    close();
    watch();
  };
  function group(name) {
    const visible = name === active;
    return (
      <div
        key={name}
        class="nav-group"
        onPointerEnter={(e) => {
          if (e.pointerType === 'mouse') intent(name);
        }}
        onPointerLeave={(e) => {
          if (e.pointerType === 'mouse') intent('');
        }}
      >
        <button
          type="button"
          aria-expanded={visible}
          aria-controls={visible ? 'menu-' + name : null}
          onFocus={() => {
            if (active && active !== name) close();
          }}
          onClick={(e) => {
            clearTimeout(timer.current);
            if (visible && (pinned.current === name || e.detail === 0)) {
              close();
              return;
            }
            pinned.current = name;
            set(name);
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              clearTimeout(timer.current);
              if (visible) first(name);
              else {
                focusMenu.current = name;
                set(name);
              }
            }
          }}
        >
          {name}
          <I name="ChevronDown" size={14} />
        </button>
        {visible && (
          <div
            class={'menu-panel ' + name}
            id={'menu-' + name}
            onKeyDown={(e) => {
              if (e.key === 'Escape') e.preventDefault();
            }}
          >
            <div class="pop-menu">
              <MenuItems name={name} close={close} />
              {name === 'Product' && (
                <div class="drop-actions">
                  <button onClick={tour}>
                    <I name="CirclePlay" size={17} />
                    Watch the tour
                  </button>
                  <Link cls="link" href={demo()}>
                    Open demo
                  </Link>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    );
  }
  return (
    <header class={'nav-shell' + (down ? ' scrolled' : '')}>
      <nav aria-label="Main navigation" ref={nav}>
        <div onClick={close} onFocusIn={close} class="brand-holder">
          <Brand />
        </div>
        {!mobile ? (
          <>
            <div class="links">
              {group('Product')}
              {group('Teams')}
              <a href="/pilot/" onClick={close} onFocus={close}>
                Hospital pilot
              </a>
              {group('Resources')}
            </div>
            <Link href="/contact/" cls="go primary book" onClick={close} onFocus={close}>
              Book a walkthrough
            </Link>
          </>
        ) : (
          <>
            <Link href="/contact/" cls="book-small" icon={false} onClick={close}>
              Walkthrough
            </Link>
            <button
              type="button"
              class="tool"
              ref={menu}
              aria-expanded={open}
              aria-label={open ? 'Close menu' : 'Open menu'}
              onClick={() => {
                show(!open);
                set('');
              }}
            >
              <I name={open ? 'X' : 'Menu'} size={20} />
            </button>
            {open && (
              <div class="mobile-menu">
                {['Product', 'Teams', 'Hospital pilot', 'Resources'].map((name) =>
                  name === 'Hospital pilot' ? (
                    <a class="mobile-link" href="/pilot/" onClick={close}>
                      {name}
                      <I name="ArrowRight" size={17} />
                    </a>
                  ) : (
                    <div>
                      <button
                        class="mobile-link"
                        type="button"
                        aria-expanded={name === active}
                        onClick={() => set(active === name ? '' : name)}
                      >
                        {name}
                        <I name={active === name ? 'ChevronUp' : 'ChevronDown'} size={17} />
                      </button>
                      {active === name && <MenuItems name={name} close={close} />}
                    </div>
                  ),
                )}
                <div class="drop-actions">
                  <button onClick={tour}>
                    <I name="CirclePlay" size={18} />
                    Watch the tour
                  </button>
                  <Link cls="link" href={demo()}>
                    Open demo
                  </Link>
                </div>
              </div>
            )}
          </>
        )}
      </nav>
    </header>
  );
}
export function Questions({
  items,
  title = 'What hospitals ask us',
  sub = 'Explore the workflow with a sample list, then decide which parts your team would like to rehearse.',
  href = '/contact/',
  action = 'Book a walkthrough',
}) {
  return (
    <section class="wrap faq">
      <div>
        <h2>{title}</h2>
        {sub && <p>{sub}</p>}
        <Link cls="link" href={href}>
          {action}
        </Link>
      </div>
      <div class="answers">
        {items.map(([q, a]) => (
          <details key={q} name="questions">
            <summary>
              {q}
              <I name="ChevronDown" size={19} />
            </summary>
            <p>{a}</p>
          </details>
        ))}
      </div>
    </section>
  );
}
export function Closing({ topic = 'walkthrough' }) {
  return (
    <section class="closing">
      <div class="wrap last-scene">
        <div>
          <h2>
            Bring your <em>theatre team.</em>
          </h2>
          <p>
            Rehearse Monday’s cancellation on a fictional list. See who checks the dates and makes each call.
          </p>
          <div class="cta-pair">
            <Link cls="go primary" href={'/contact/?topic=' + topic}>
              Book a walkthrough
            </Link>
            <Link href={demo()} cls="link">
              Open the demo
            </Link>
          </div>
        </div>
        <img
          class="plate"
          width="1536"
          height="1024"
          src={MEDIA.theatre}
          alt="An empty operating theatre in the morning light."
        />
      </div>
    </section>
  );
}
const cols = [
  [
    'Product',
    ['Theatre workspace', '/product/'],
    ['Booking changes', '/product/?view=handoff'],
    ['Register and payments', '/product/?view=register'],
    ['Hospital pilot', '/pilot/'],
  ],
  ['Teams', ...departments.map((d) => [d.title, '/teams/' + d.roles[0] + '/'])],
  [
    'Resources',
    ['Field notes', '/notes/'],
    ['Security and privacy', '/security/'],
    ['Capacity calculator', '/pilot/?view=time'],
    ['Book a walkthrough', '/contact/'],
  ],
];
export function Footer() {
  return (
    <footer class="footer">
      <div class="wrap">
        <div class="footer-top">
          <div class="footer-about">
            <Brand reversed />
            <p>Elective theatre coordination for cataract teams in South Africa.</p>
          </div>
          {cols.map(([title, ...links]) => (
            <div class="footer-links">
              <b>{title}</b>
              {links.map(([txt, href]) => (
                <a href={href}>{txt}</a>
              ))}
            </div>
          ))}
        </div>
        <div class="bottom">
          <span>© 2026 CaseBaton</span>
          <span>Examples use fictional records.</span>
          <a href="/legal/privacy/">Privacy notice</a>
          <a href="/legal/terms/">Website terms</a>
        </div>
      </div>
    </footer>
  );
}

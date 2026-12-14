import { announceView } from './preview-link.mjs';
import { Watch } from './movie.jsx';
import { Notes, Article, Legal, notes } from './notes.jsx';
import { Contact } from './contact.jsx';
import { Pilot } from './pilot.jsx';
import { Security } from './security.jsx';
import { Teams } from './team.jsx';
import { h, render, Fragment } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { screenDemo, I, Button, Link, Glyphs } from './ui.jsx';
import { Desk } from './desk.jsx';
import { Header, Footer, Questions, Closing } from './shell.jsx';
import { Product } from './product.jsx';
import { ViewShot } from './captures.jsx';

const questions = [
  [
    'Which theatre lists can we start with?',
    'The first workflow covers adult elective cataract surgery at one South African private facility. A rehearsal only needs one theatre team and its referring practices.',
  ],
  [
    'Does this replace the booking system?',
    'Your hospital keeps the official list. The booker makes the change there and records the evidence in CaseBaton. An approved list import can support a pilot before any direct integration.',
  ],
  [
    'Who decides which patient to call?',
    'The team reviews clinical priority and waiting-list order, then checks who opted in and whose funding, clinical reviews, transport and lens fit the earlier date. Staff make the offer.',
  ],
  [
    'What happens if the patient says no?',
    'The original booking stays in place. The clerk records the answer and can review the next eligible case. The person who cancelled still needs a follow-up.',
  ],
  [
    'Can we use it with our own records?',
    'Start with the fictional demo. Real records need a separate staff environment, facility authorisation, appropriate agreements and a tested recovery plan.',
  ],
];

function Home({ watch }) {
  const [shown, preview] = useState(false);
  return (
    <>
      <section class="hero">
        <div class="intro">
          <h1>
            Fill open theatre slots with
            <br class="desktop-break" /> patients who are ready.
          </h1>
          <p>
            <span class="wide-copy">
              CaseBaton helps cataract teams offer earlier dates, check the hospital booking and follow up
              with both patients when a case is cancelled.
            </span>
            <span class="small-copy">
              When a cataract case is cancelled, offer an earlier date, verify the booking and follow up with
              both patients.
            </span>
          </p>
          <div class="cta-pair">
            <Link href={screenDemo('opening')} cls="go blue">
              Open the demo
            </Link>
            <Button icon="CirclePlay" lead onClick={watch}>
              Watch the tour
            </Button>
          </div>
        </div>
        <Desk />
      </section>
      <Teams />
      <section class="wrap overview-band">
        <div class="overview-copy">
          <span class="kicker">
            <I name="PanelTop" size={18} />
            The workspace
          </span>
          <h2>See what the clerk sees.</h2>
          <p>
            It’s Friday at 14:08. Thandi can call K.M. to confirm Monday’s booking. A second case is on hold
            until the hospital checks both dates.
          </p>
          <Link href="#/product/?view=today" cls="link">
            Explore the workspace
          </Link>
        </div>
        <div class="today-paper">
          <div class="shell">
            <button
              type="button"
              class="workspace-preview"
              aria-haspopup="dialog"
              aria-label="Enlarge the clerk workspace"
              onClick={() => preview(true)}
            >
              <picture>
                <source media="(max-width: 600px)" srcset={MEDIA['today-mobile']} width="390" height="738" />
                <img
                  src={MEDIA.today}
                  alt="Theatre clerk workspace showing a callback due at 14:30 and a second case on hold."
                  width="1440"
                  height="900"
                />
              </picture>
              <span>
                <I name="Maximize2" size={18} />
              </span>
            </button>
          </div>
        </div>
      </section>
      <Questions
        title="Before your first list"
        sub="Start with a rehearsal. Work out how CaseBaton fits your hospital’s booking process."
        href="#/pilot/"
        action="See how a pilot works"
        items={questions}
      />
      {shown && <ViewShot name="today" close={() => preview(false)} />}
    </>
  );
}
function address() {
  const [raw, query = ''] = location.hash.slice(1).split('?');
  const [page = '', detail = ''] = raw.split('/').slice(1);
  const params = new URLSearchParams(query);
  return {
    page,
    detail,
    view: params.get('view'),
    topic: params.get('topic'),
    path: raw,
    hash: location.hash,
  };
}
function Missing() {
  return (
    <section class="wrap missing-page">
      <span class="kicker">404</span>
      <h1>That page has moved.</h1>
      <p>Try the theatre list or open the workspace.</p>
      <div class="cta-pair">
        <Link cls="go blue" href="#/">
          Back to the list
        </Link>
        <Link href="#/product/">See the workspace</Link>
      </div>
    </section>
  );
}
function focusRoute({ page, view }) {
  let target = 'main';
  if (page === 'pilot' && view === 'time') target = 'time';
  if (page === 'product' && ['handoff', 'hold'].includes(view)) target = 'transfer-heading';
  if (page === 'product' && view === 'register') target = 'register-heading';
  const el = document.getElementById(target);
  if (target === 'main') window.scrollTo(0, 0);
  else el?.scrollIntoView({ block: 'start' });
  el?.focus({ preventScroll: true });
}
function App() {
  const [route, change] = useState(() => ({ ...address(), entry: 0 })),
    [watching, watch] = useState(false);
  const { page, detail, view, topic, hash } = route;
  const titles = {
    '': 'Elective theatre coordination',
    product: 'Theatre workspace',
    teams: 'Teams',
    pilot: 'Hospital pilot',
    security: 'Security and privacy',
    contact: 'Book a walkthrough',
    notes: 'Field notes',
    legal: detail === 'terms' ? 'Website terms' : 'Privacy notice',
  };
  useEffect(() => {
    // A tab can replace its own hash without remounting the page. An explicit
    // navigation back to the starting tab must still create a new view.
    const refresh = () => {
      watch(false);
      change((prev) => ({ ...address(), entry: prev.entry + 1 }));
    };
    const repeat = (e) => {
      if (e.defaultPrevented || e.button || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      const link = e.target.closest('a[href^="#/"]');
      if (link?.hash === location.hash) {
        e.preventDefault();
        focusRoute(address());
      }
    };
    window.addEventListener('hashchange', refresh);
    document.addEventListener('click', repeat);
    return () => {
      window.removeEventListener('hashchange', refresh);
      document.removeEventListener('click', repeat);
    };
  }, []);
  useEffect(() => {
    document.title = (Object.hasOwn(titles, page) ? titles[page] : 'Page unavailable') + ' | CaseBaton';
    announceView();
    if (!hash && !route.entry) return;
    const id = requestAnimationFrame(() => focusRoute(route));
    return () => cancelAnimationFrame(id);
  }, [route]);
  const movie = () => watch(true);
  let body;
  switch (page) {
    case '':
      body = <Home watch={movie} />;
      break;
    case 'product':
      body = <Product view={view} />;
      break;
    case 'teams':
      body = <Teams initial={detail} standalone />;
      break;
    case 'pilot':
      body = <Pilot />;
      break;
    case 'security':
      body = <Security />;
      break;
    case 'notes': {
      const j = notes.findIndex((n) => n.slug === detail);
      body = !detail ? <Notes /> : j >= 0 ? <Article index={j} /> : <Missing />;
      break;
    }
    case 'legal':
      body = ['privacy', 'terms'].includes(detail) ? <Legal kind={detail} /> : <Missing />;
      break;
    case 'contact':
      body = <Contact initial={topic} />;
      break;
    default:
      body = <Missing />;
  }
  return (
    <>
      <Glyphs />
      <a
        href="#main"
        class="skip"
        onClick={(e) => {
          e.preventDefault();
          document.getElementById('main').focus();
          window.scrollTo(0, 0);
        }}
      >
        Skip to content
      </a>
      <Header watch={movie} route={route.entry} />
      <main id="main" tabIndex="-1" key={route.entry}>
        {body}
        {!['contact', 'legal'].includes(page) && (
          <Closing topic={page === 'pilot' ? 'pilot' : page === 'security' ? 'security' : 'walkthrough'} />
        )}
      </main>
      <Footer />
      {watching && <Watch close={() => watch(false)} />}
    </>
  );
}
render(<App />, document.getElementById('app'));

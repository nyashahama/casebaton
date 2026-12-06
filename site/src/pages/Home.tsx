import { Icon, type IconName } from '../components/Icon';
import { Page } from '../components/Layout';
import { Carousel, ScrollWords, Walkthrough, type Feature, type Step } from '../components/Motion';
import { list, offerStates } from '../content/states';
import { AppFrame, MoveScreen } from '../screens/Screens';
import { Button, Checks, delay, Dot, Faq, Head, Mark, Pill, type FaqItem } from '../components/ui';


const moments = [
  { time: 'Friday, 14:10', title: 'The opening slips away', body: 'A case falls off Monday’s list. The release arrives by phone, nobody confirms the room and team are still staffed, and the time goes unused.' },
  { time: 'Friday, 16:45', title: 'The move half-happens', body: 'The booking changes in one system but the reply never comes back. Is Wednesday released? Is Monday booked? Two people assume the other checked.' },
  { time: 'Saturday, 09:20', title: 'The patient hears two dates', body: 'Someone calls with the new date before the hospital confirms it. Nobody owns the callback when the plan changes again.' },
];

const steps: Step[] = [
  {
    id: 'worklist', n: '01', tag: 'Release', owner: 'Theatre manager', time: '13:40',
    title: 'Every task has one owner and a due time.',
    body: 'Overdue work first, then upcoming deadlines, then list order. Each row shows who owns it and when the hospital list was last checked.',
    points: ['Releases confirmed as staffed before anyone is offered', 'Source freshness on every row'],
  },
  {
    id: 'reserve', n: '02', tag: 'Offer', owner: 'Theatre clerk', time: '14:02',
    title: 'Offer the opening to a patient who is ready.',
    body: 'Opted-in patients in clinical priority order, screened for funding, lens, team, anaesthesia and the new date. Every exclusion is explained.',
    points: ['One offer at a time', 'A decline or expiry keeps the existing place'],
  },
  {
    id: 'move', n: '03', tag: 'Move', owner: 'Hospital booker', time: '14:06',
    title: 'The hospital changes the booking. CaseBaton checks both ends.',
    body: 'A named booker changes the official list with their own identity. If the reply goes missing, both places stay held and a duty owner takes over.',
    points: ['Unknown is a state, not a guess', 'Claims persist until reconciled'],
  },
  {
    id: 'call', n: '04', tag: 'Call', owner: 'Coordinator', time: '14:25',
    title: 'Say only what the hospital has confirmed.',
    body: 'The coordinator checks the recipient and contact holds, then reads scripted wording for exactly what the hospital record shows.',
    points: ['No call before verification', 'Every outcome logged with its owner'],
  },
];

function MiniRows({ rows }: { rows: [string, string, string?][] }) {
  return (
    <div className="mini">
      {rows.map(([a, b, tone]) => (
        <div className="mini-row" key={a}>
          <Dot tone={(tone as 'ok') ?? 'plain'} />
          <span>{a}</span>
          <em>{b}</em>
        </div>
      ))}
    </div>
  );
}

const features: Feature[] = [
  {
    icon: 'inbox', title: 'Coordinator worklist', href: '/product/#worklist', tint: '#5b5a3a',
    body: 'Overdue first, then deadlines, then list order. Every row has an owner.',
    visual: <MiniRows rows={[['Confirm release staffed', 'Overdue', 'risk'], ['Verify funding', '14:30', 'warn'], ['Lens for right eye', '15:00', 'info'], ['Anaesthesia attested', '16:15']]} />,
  },
  {
    icon: 'file', title: 'Readiness evidence', href: '/product/#evidence', tint: '#3d4a5e',
    body: 'Funding, lens, team and clinical facts, recorded by whoever is accountable.',
    visual: <MiniRows rows={[['Funding', 'Verified', 'ok'], ['Lens model', 'Reserved', 'ok'], ['Team', 'Staffed', 'ok'], ['Anaesthesia', 'Recheck', 'warn']]} />,
  },
  {
    icon: 'users', title: 'Screened reserve list', href: '/product/#reserve', tint: '#3f5a45',
    body: 'Clinical priority order, with every exclusion explained in plain words.',
    visual: <MiniRows rows={[['1 · CB-024', 'Ready', 'ok'], ['2 · CB-031', 'Funding', 'warn'], ['3 · CB-027', 'Lens', 'warn'], ['4 · CB-019', 'Review', 'warn']]} />,
  },
  {
    icon: 'handoff', title: 'One offer at a time', href: '/product/#offers', tint: '#4e3f5c',
    body: 'One clerk, one offer, one patient. Nobody is double-booked into a slot.',
    visual: <div className="mini mini-states">{list(offerStates).map((s) => <span key={s.id} className={s.id === 'accepted' ? 'is-on' : ''}>{s.label}</span>)}</div>,
  },
  {
    icon: 'shield', title: 'Dual-end verification', href: '/product/#verify', tint: '#2f5257',
    body: 'Official only when the new booking and the released slot are both seen.',
    visual: <div className="mini mini-ends"><span><Icon name="check" size={12} />Monday booked</span><span><Icon name="check" size={12} />Wednesday released</span><span><Icon name="check" size={12} />Same change</span></div>,
  },
  {
    icon: 'chart', title: 'Linked outcomes', href: '/product/#outcomes', tint: '#5c4234',
    body: 'Register, vacated slot and collections reconciled, each on its own.',
    visual: <div className="mini mini-bars">{[38, 54, 46, 72, 64, 88].map((h, i) => <span key={i} style={{ height: `${h}%` }} />)}</div>,
  },
];

const targets = [
  { value: '<2s', label: 'Worklist response', note: '95th percentile, 30 staff in a session' },
  { value: '<60s', label: 'To a named owner', note: 'After a lost hospital reply' },
  { value: '99.5%', label: 'Availability', note: 'During agreed staffed hours' },
  { value: '≤15m', label: 'Recovery point', note: 'Restore rehearsed before writes resume' },
];

const pillars: { icon: IconName; title: string; body: string }[] = [
  { icon: 'building', title: 'Hospital', body: 'Keeps the official list. Its booker executes every change.' },
  { icon: 'stethoscope', title: 'Practice', body: 'Sees its own cases, funding and readiness, nothing more.' },
  { icon: 'phone', title: 'Patient', body: 'Hears one confirmed date, from one named person.' },
];

const faqs: FaqItem[] = [
  { q: 'What is CaseBaton?', a: <p>Coordination software for elective theatre lists. It tracks short-notice openings, the readiness of waiting patients, the offer, the hospital booking change and the patient callback, with one named owner for each outstanding task.</p> },
  { q: 'Does it replace the hospital booking system?', a: <p>No. The hospital booking system stays the source of truth. A named hospital booker makes every change using their own identity. CaseBaton records the intended move, protects both places while it’s pending, and checks the result against the hospital record.</p> },
  { q: 'What if the hospital’s reply never comes back?', a: <p>The move becomes <strong>unknown</strong>. Both the original and the offered place stay protected, a duty owner is assigned within a minute, and the patient gets a staffed callback without being promised either date. A timeout never releases the claims.</p> },
  { q: 'Who decides which patient is offered the slot?', a: <p>Clinical priority and the hospital’s waiting-list order. CaseBaton screens opted-in patients against fit, funding, resources, staff and the new date, and explains each exclusion. Changing who is offered first needs an attributable reason.</p> },
  { q: 'Does it make clinical decisions?', a: <p>No. Surgeons and anaesthesia teams attest their own decisions in the clinical record. CaseBaton keeps the reference, who verified it and when it needs rechecking.</p> },
  { q: 'How do we start?', a: <p>With a qualification call and a rehearsal on fictional cases. No live patient details are needed until a read-only shadow stage. <a className="link" href="/pilot/">See the pilot stages</a>.</p> },
];

export default function Home() {
  return (
    <Page>
      {/* Hero */}
      <section className="hero hero-theatre" aria-labelledby="hero-title">
        <div className="theatre-light" aria-hidden="true">
          <svg className="theatre-lamp" viewBox="0 0 220 96" width="220" height="96">
            <defs>
              <radialGradient id="lamp-face" cx="50%" cy="45%" r="55%">
                <stop offset="0" stopColor="#f6fcfb" />
                <stop offset="0.6" stopColor="#d5ece8" />
                <stop offset="1" stopColor="#8fb7b1" />
              </radialGradient>
              <linearGradient id="lamp-body" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor="#2a302f" />
                <stop offset="1" stopColor="#141817" />
              </linearGradient>
            </defs>
            {/* arm from the ceiling, with a joint above the dish */}
            <path d="M110 0 V30" stroke="#3a4140" strokeWidth="4" strokeLinecap="round" />
            <circle cx="110" cy="32" r="5" fill="#444b4a" />
            <path d="M110 36 V46" stroke="#3a4140" strokeWidth="3" />
            {/* dish: body, rim, lit face */}
            <ellipse cx="110" cy="62" rx="98" ry="26" fill="url(#lamp-body)" />
            <ellipse cx="110" cy="66" rx="90" ry="21" fill="#0d100f" />
            <ellipse cx="110" cy="67" rx="84" ry="18" fill="url(#lamp-face)" />
            {/* LED cells in two rings, seen in perspective */}
            {Array.from({ length: 14 }, (_, i) => {
              const a = (i / 14) * Math.PI * 2;
              return <circle key={`o${i}`} cx={110 + Math.cos(a) * 68} cy={67 + Math.sin(a) * 13.5} r="3" fill="#fff" opacity="0.9" />;
            })}
            {Array.from({ length: 8 }, (_, i) => {
              const a = (i / 8) * Math.PI * 2 + 0.4;
              return <circle key={`i${i}`} cx={110 + Math.cos(a) * 30} cy={67 + Math.sin(a) * 6} r="2.6" fill="#fff" opacity="0.95" />;
            })}
            {/* sterile handle at the centre */}
            <ellipse cx="110" cy="67" rx="11" ry="4.5" fill="#1d2221" />
            <ellipse cx="110" cy="66" rx="6" ry="2.4" fill="#39403e" />
          </svg>
          <div className="theatre-cone" />
        </div>
        <div className="hero-content wrap">
          <a className="hero-note rise" href="/notes/the-hospital-owns-the-booking/">
            <span className="hero-note-tag">Field note</span>
            <span>Why the hospital owns the booking</span>
            <svg width="12" height="12" viewBox="0 0 16 16" aria-hidden="true"><path d="M6 3.5 10.5 8 6 12.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
          </a>
          <h1 id="hero-title" className="hero-title rise" style={delay(80)}>
            Fill the opening.<br /><span className="dim">Protect the booking.</span>
          </h1>
          <p className="hero-lede rise" style={delay(160)}>
            When a slot on an elective cataract list opens at short notice, CaseBaton shows who is ready to take it, what the hospital has confirmed, and who calls the patient next.
          </p>
          <div className="hero-actions rise" style={delay(240)}>
            <Button href="/contact/" variant="light">Book a walkthrough</Button>
            <Button href="/#how-it-works" variant="glass">See how it works</Button>
          </div>
        </div>
        <div className="hero-stage wrap rise" style={delay(320)}>
          <div className="hero-frame">
            <AppFrame active="move" label="CaseBaton move screen: both places held while the hospital reply is missing. Fictional case data.">
              <MoveScreen />
            </AppFrame>
          </div>
        </div>
      </section>

      {/* Statement */}
      <section className="statement section" aria-label="The problem">
        <div className="wrap">
          <ScrollWords as="h2" className="display statement-text" text="A slot opens on Friday. By Monday, nobody’s sure who called the patient." />
          <div className="moments">
            {moments.map((m, i) => (
              <article className="moment" key={m.title} data-reveal style={delay(i * 90)}>
                <p className="moment-time num">{m.time}</p>
                <h3 className="h3">{m.title}</h3>
                <p className="body small">{m.body}</p>
              </article>
            ))}
          </div>
          <p className="statement-close body" data-reveal>
            <Mark size={14} /> CaseBaton turns each of these moments into a task with one owner, a due time and the evidence needed to close it.
          </p>
        </div>
      </section>

      {/* Walkthrough */}
      <section id="how-it-works" className="section walk-section" aria-labelledby="walk-title">
        <div className="wrap-wide">
          <Head
            id="walk-title"
            align="split"
            title={<>One opening. Four handoffs. <span className="dim">An owner at every one.</span></>}
            lede="Follow one fictional booking through each handoff: the theatre lead, the booker who changes the hospital record, and the coordinator who calls the patient."
          />
          <Walkthrough steps={steps} />
        </div>
      </section>

      {/* Features */}
      <section className="section-tight" aria-labelledby="features-title">
        <div className="wrap">
          <Head id="features-title" title={<>Six tools, one record.<br /><span className="dim">Each one closes a handoff.</span></>} />
        </div>
        <div className="wrap-wide" data-reveal>
          <Carousel items={features} />
        </div>
      </section>

      {/* Targets and invariants */}
      <section className="section-tight proof" aria-labelledby="targets-title">
        <div className="wrap">
          <h2 id="targets-title" className="sr-only">Proposed pilot engineering targets</h2>
          <dl className="targets" data-reveal>
            {targets.map((t) => (
              <div className="target" key={t.label}>
                <dd className="target-value num">{t.value}</dd>
                <dt className="target-label">{t.label}</dt>
                <dd className="target-note">{t.note}</dd>
              </div>
            ))}
          </dl>
          <p className="targets-caption micro" data-reveal>Proposed targets from the design baseline. Each pilot site confirms them before go-live.</p>

          <div className="proof-grid">
            <figure className="proof-quote" data-reveal>
              <Pill tone="warn">Result unknown</Pill>
              <blockquote className="h3">“The hospital is checking your booking. The bookings team will confirm your date with you.”</blockquote>
              <p className="body small">Scripted wording once a change has been attempted but the hospital hasn’t replied. Staff never name a date the hospital record doesn’t show, not even the original one.</p>
              <figcaption className="micro muted">Fictional case CB-024</figcaption>
            </figure>
            <div className="proof-art" data-reveal style={delay(100)}>
              <img src="/art/dusk-small.webp" alt="" loading="lazy" />
              <div className="proof-art-stats">
                <div><span className="num">1</span><small>offer out at a time</small></div>
                <div><span className="num">2</span><small>ends verified per move</small></div>
                <div className="wide"><span className="num">0</span><small>patient calls before the hospital confirms</small></div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Interlude */}
      <section className="interlude" aria-labelledby="interlude-title">
        <div className="interlude-art" aria-hidden="true">
          <img src="/art/noon.webp" srcSet="/art/noon-small.webp 1280w, /art/noon.webp 2560w" sizes="100vw" alt="" loading="lazy" />
        </div>
        <div className="interlude-content wrap">
          <h2 id="interlude-title" className="h2" data-reveal>One record for the<br />whole theatre list.</h2>
          <p className="body interlude-lede" data-reveal>The hospital owns the booking. CaseBaton owns the follow-through, so each party sees what it needs and no more.</p>
          <div className="interlude-mark" aria-hidden="true" data-reveal><Mark size={72} /></div>
          <div className="pillars">
            {pillars.map((p, i) => (
              <div className="pillar" key={p.title} data-reveal style={delay(i * 80)}>
                <p className="pillar-title"><Icon name={p.icon} size={14} />{p.title}</p>
                <p className="small">{p.body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Pilot */}
      <section className="section" aria-labelledby="pilot-title">
        <div className="wrap">
          <Head
            id="pilot-title"
            title={<>Start with a rehearsal. <span className="dim">Not a rollout.</span></>}
            lede="Every pilot moves through stages with exit evidence. Nothing changes the live list until your team has rehearsed, shadowed and signed off."
          />
          <div className="plans">
            <article className="plan" data-reveal>
              <Pill>Weeks 1–3</Pill>
              <h3 className="plan-title">Qualify and rehearse</h3>
              <p className="body small">Map your list authority, roles and sources. Staff walk fictional cases through declines, duplicates and a lost reply.</p>
              <Checks items={['No live patient data', 'Signed-off sample mapping', 'Call wording tested with patients']} />
            </article>
            <article className="plan plan-feature" data-reveal style={delay(90)}>
              <Pill>Weeks 4–10</Pill>
              <h3 className="plan-title">Shadow the real list</h3>
              <p className="body small">Import authorised lists read-only and track readiness beside normal practice. Nothing changes the live list.</p>
              <div className="plan-art">
                <img src="/art/dusk-small.webp" alt="" loading="lazy" />
                <Checks items={['Baseline reconstructed', 'Identifiers reconciled', 'Register outcomes matched', 'Freshness and blockers tracked']} />
              </div>
            </article>
            <article className="plan" data-reveal style={delay(180)}>
              <Pill>From week 11</Pill>
              <h3 className="plan-title">Operate under supervision</h3>
              <p className="body small">One clinical team runs the full workflow with a duty owner and a recovery plan, against a comparison group.</p>
              <Checks items={['Pause rule on any unsafe move', 'Patient benefit reported', 'Safety and fairness reviewed']} />
            </article>
          </div>
          <p className="plans-note micro muted" data-reveal>Durations are a planning example. Each site agrees its own timeline. <a className="link" href="/pilot/">See all six stages</a></p>
        </div>
      </section>

      {/* FAQ */}
      <section className="section-tight" aria-labelledby="faq-title">
        <div className="wrap faq-layout">
          <div className="faq-intro" data-reveal>
            <h2 id="faq-title" className="h2">What theatre teams <span className="dim">ask us first.</span></h2>
            <p className="body small">Straight answers on authority, uncertainty and the patient call.</p>
            <div className="faq-more">
              <p className="small">Can’t find what you’re looking for?</p>
              <Button href="/contact/" variant="glass" size="sm">Talk to us</Button>
            </div>
          </div>
          <div data-reveal style={delay(100)}><Faq items={faqs} /></div>
        </div>
      </section>
    </Page>
  );
}

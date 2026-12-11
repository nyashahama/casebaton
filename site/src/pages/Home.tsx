import { Page } from '../components/Layout';
import { EmptySlotCalculator } from '../components/Calculator';
import { SameFriday, Walkthrough, type FridayEvent, type Step } from '../components/Motion';
import { AppFrame, ReserveScreen } from '../screens/Screens';
import { TheatreLight } from '../components/Light';
import { Button, Checks, delay, Faq, Head, Pill, type FaqItem } from '../components/ui';

// The home page tells one story: a slot opens on Friday afternoon, and
// either nobody owns what happens next, or every handoff has an owner.
// Light carries the meaning throughout: lit means owned and confirmed.

const without: FridayEvent[] = [
  { time: 'Fri 14:10', title: 'The opening slips away', body: 'A case falls off Monday’s list. The release arrives by phone, nobody confirms the room and team are still staffed, and the time goes unused.' },
  { time: 'Fri 16:45', title: 'The move half-happens', body: 'The booking changes in one system but the reply never comes back. Is Wednesday released? Is Monday booked? Two people assume the other checked.' },
  { time: 'Sat 09:20', title: 'The patient hears two dates', body: 'Someone calls with the new date before the hospital confirms it. Nobody owns the callback when the plan changes again.' },
];

const withIt: FridayEvent[] = [
  { time: 'Fri 13:40', owner: 'Theatre manager', title: 'The release is confirmed staffed', body: 'Monday 08:00 is open, and the room and team are confirmed before anyone is offered it.' },
  { time: 'Fri 14:02', owner: 'Theatre clerk', title: 'One ready patient is offered it', body: 'Funding, lens, team and anaesthesia are verified for Monday. One offer goes out, and a decline keeps the patient’s place.' },
  { time: 'Fri 14:06', owner: 'Hospital booker', title: 'The hospital changes the booking', body: 'The booker moves it in the hospital system. CaseBaton checks that Monday is booked and Wednesday released.' },
  { time: 'Fri 14:25', owner: 'Coordinator', title: 'One person calls, once', body: 'The patient hears the date the hospital has confirmed, from one named person, in their own language.' },
];

const steps: Step[] = [
  {
    id: 'worklist', n: '01', tag: 'Release', owner: 'Theatre manager', time: '13:40',
    title: 'Every task has one owner and a due time.',
    body: 'Overdue work first, then upcoming deadlines, then list order. Each row shows who owns it and when the hospital list was last checked.',
    points: ['Releases confirmed as staffed before anyone is offered', 'Every row shows how fresh its information is'],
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
    points: ['“We don’t know yet” is a state, not a guess', 'Both places stay held until the hospital record settles it'],
  },
  {
    id: 'call', n: '04', tag: 'Call', owner: 'Coordinator', time: '14:25',
    title: 'Say only what the hospital has confirmed.',
    body: 'The coordinator checks the recipient and contact holds, then reads scripted wording for exactly what the hospital record shows.',
    points: ['No call before the hospital confirms', 'Every outcome logged with its owner'],
  },
];

const rules = [
  { n: '1', text: 'offer out at a time, so two patients are never promised one slot' },
  { n: '2', text: 'ends checked on every move: the new booking and the released one' },
  { n: '0', text: 'patient calls before the hospital has confirmed the date' },
];

const faqs: FaqItem[] = [
  { q: 'What is CaseBaton?', a: <p>Coordination software for elective theatre lists. It tracks short-notice openings, the readiness of waiting patients, the offer, the hospital booking change and the patient callback, with one named owner for each outstanding task.</p> },
  { q: 'Does it replace the hospital booking system?', a: <p>No. The hospital booking system stays the source of truth. A named hospital booker makes every change using their own identity. CaseBaton records the intended move, protects both places while it’s pending, and checks the result against the hospital record.</p> },
  { q: 'What if the hospital’s reply never comes back?', a: <p>The move is marked <strong>unknown</strong>. Both the original and the offered place stay protected, a duty owner is assigned within a minute, and the patient gets a staffed callback without being promised either date. A timeout never releases a place.</p> },
  { q: 'Who decides which patient is offered the slot?', a: <p>Clinical priority and the hospital’s waiting-list order. CaseBaton screens opted-in patients against fit, funding, resources, staff and the new date, and explains each exclusion. Changing who is offered first needs an attributable reason.</p> },
  { q: 'Does it make clinical decisions?', a: <p>No. Surgeons and anaesthesia teams attest their own decisions in the clinical record. CaseBaton keeps the reference, who verified it and when it needs rechecking.</p> },
  { q: 'Where is CaseBaton today?', a: <p>Pilot-ready, and not yet live at any hospital. A pilot starts with a rehearsal on fictional cases, and no live patient details are needed until a read-only shadow stage. <a className="link" href="/pilot/">See the pilot stages</a>.</p> },
];

export default function Home() {
  return (
    <Page>
      {/* Hero: the outcome, who it is for, and the product moment that delivers it */}
      <section className="hero hero-theatre" aria-labelledby="hero-title">
        <TheatreLight />
        <div className="hero-content wrap">
          <p className="eyebrow hero-eyebrow rise">For elective cataract lists at South African private hospitals</p>
          <h1 id="hero-title" className="hero-title rise" style={delay(80)}>
            Friday’s cancellation.<br /><span className="dim">Monday’s operation.</span>
          </h1>
          <p className="hero-lede rise" style={delay(160)}>
            When a slot opens at short notice, CaseBaton finds the patient who is actually ready, gets the hospital booking changed and checked at both ends, and makes sure one named person calls them.
          </p>
          <div className="hero-actions rise" style={delay(240)}>
            <Button href="/contact/" variant="light">Book a walkthrough</Button>
            <Button href="#friday" variant="glass">See the same Friday</Button>
          </div>
          <p className="hero-status rise" style={delay(300)}><span className="hero-status-dot" aria-hidden="true" />Pilot-ready. Not yet live at any hospital.</p>
        </div>
        <div className="hero-stage wrap rise" style={delay(360)}>
          <div className="hero-frame">
            <AppFrame active="reserve" label="CaseBaton opening screen: Monday 08:00 released, and the one patient verified as ready is offered it. Fictional case data.">
              <ReserveScreen />
            </AppFrame>
          </div>
        </div>
      </section>

      {/* What an empty slot costs, from the visitor's own figures */}
      <section className="section cost" aria-labelledby="cost-title">
        <div className="wrap">
          <Head
            id="cost-title"
            align="split"
            title={<>An empty slot is time <span className="dim">you’ve already paid for.</span></>}
            lede="The room is booked, the team is rostered, and a patient on the waiting list is ready. Put in your own numbers."
          />
          <div className="cost-grid">
            <div data-reveal><EmptySlotCalculator /></div>
            <figure className="cost-fact" data-reveal style={delay(100)}>
              <p className="cost-fact-value ref">48<small>%</small></p>
              <blockquote>Overall theatre utilisation in a South African private hospital group, against the 70 to 80% its authors call realistic.</blockquote>
              <figcaption>
                Hartmann and Sunjka, <a className="link" href="https://doi.org/10.7196/SAMJ.6460">South African Medical Journal, 2013</a>. They found no published utilisation benchmarks for private theatres in South Africa. A pilot measures yours.
              </figcaption>
            </figure>
          </div>
        </div>
      </section>

      {/* The same Friday, twice: light means someone owns it */}
      <section id="friday" className="section story" aria-labelledby="friday-title">
        <div className="wrap">
          <Head
            id="friday-title"
            title={<>The same Friday, <span className="dim">twice.</span></>}
            lede="A Monday 08:00 cataract slot opens at 13:20. Switch between the Friday most lists have today and the one CaseBaton is built for."
          />
          <SameFriday
            without={without}
            withIt={withIt}
            outcomes={{
              without: 'Monday 08:00 goes unused, and two people each think the other called the patient.',
              with: 'Monday 08:00 is filled by 14:25, the Wednesday slot is back on the list, and the patient was called once.',
            }}
          />
        </div>
      </section>

      {/* Each handoff on screen */}
      <section id="how-it-works" className="section walk-section" aria-labelledby="walk-title">
        <div className="wrap-wide">
          <Head
            id="walk-title"
            align="split"
            title={<>Four handoffs. <span className="dim">An owner at every one.</span></>}
            lede="The same Friday on screen: the theatre manager, the clerk who makes the offer, the booker who changes the hospital record, and the coordinator who calls the patient."
          />
          <Walkthrough steps={steps} />
        </div>
      </section>

      {/* The guarantees */}
      <section className="section-tight proof" aria-labelledby="rules-title">
        <div className="wrap">
          <div className="proof-grid">
            <div className="rules" data-reveal>
              <h2 id="rules-title" className="rules-heading">Three rules the software won’t break</h2>
              <ul>
                {rules.map((r) => <li key={r.text}><span className="ref">{r.n}</span>{r.text}</li>)}
              </ul>
            </div>
            <figure className="proof-quote" data-reveal style={delay(100)}>
              <Pill tone="warn">Hospital hasn’t replied</Pill>
              <blockquote className="h3">“The hospital is checking your booking. The bookings team will confirm your date with you.”</blockquote>
              <p className="body small">What the patient hears once a change has been attempted but the hospital hasn’t replied. Staff never name a date the hospital record doesn’t show, not even the original one.</p>
            </figure>
          </div>
        </div>
      </section>

      {/* Pilot */}
      <section className="section" aria-labelledby="pilot-title">
        <div className="wrap">
          <Head
            id="pilot-title"
            title={<>Start with a rehearsal. <span className="dim">Not a rollout.</span></>}
            lede="Nothing changes your live list until your team has rehearsed on fictional cases, shadowed the real list and signed off."
          />
          <ol className="plans">
            {[
              { when: 'Weeks 1–3', title: 'Qualify and rehearse', body: 'Map your list authority, roles and sources. Staff walk fictional cases through declines, duplicates and a lost reply.', checks: ['No live patient data', 'Signed-off sample mapping', 'Call wording tested with patients'] },
              { when: 'Weeks 4–10', title: 'Shadow the real list', body: 'Import authorised lists read-only and track readiness beside normal practice. Nothing changes the live list.', checks: ['Baseline reconstructed', 'Identifiers reconciled', 'Register outcomes matched'] },
              { when: 'From week 11', title: 'Operate under supervision', body: 'One clinical team runs the full workflow with a duty owner and a recovery plan, against a comparison group.', checks: ['Pause rule on any unsafe move', 'Patient benefit reported', 'Safety and fairness reviewed'] },
            ].map((plan, i) => (
              <li className="plan" key={plan.title} data-reveal style={delay(i * 90)}>
                <p className="plan-when ref">{plan.when}</p>
                <h3 className="plan-title">{plan.title}</h3>
                <p className="body small">{plan.body}</p>
                <Checks items={plan.checks} />
              </li>
            ))}
          </ol>
          <p className="plans-note micro muted" data-reveal>Each site agrees its own timeline. <a className="link" href="/pilot/">See all six stages</a></p>
        </div>
      </section>

      {/* FAQ */}
      <section className="section-tight" aria-labelledby="faq-title">
        <div className="wrap faq-layout">
          <div className="faq-intro" data-reveal>
            <h2 id="faq-title" className="h2">Straight <span className="dim">answers.</span></h2>
            <p className="body small">On authority, uncertainty and the patient call.</p>
            <div className="faq-more">
              <p className="small">Something we haven’t covered?</p>
              <Button href="/contact/" variant="glass" size="sm">Talk to us</Button>
            </div>
          </div>
          <div data-reveal style={delay(100)}><Faq items={faqs} /></div>
        </div>
      </section>
    </Page>
  );
}

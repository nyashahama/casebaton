import { EmptySlotCalculator } from '../components/Calculator';
import { Film } from '../components/Film';
import { Page } from '../components/Layout';
import { WorkspaceTour } from '../components/Workspace';
import { Arrow, Button, Faq, type FaqItem } from '../components/ui';

const questions: FaqItem[] = [
  { q: 'Which theatre lists does CaseBaton support?', a: <p>The first workflow covers adult elective cataract surgery at a single South African private facility. It brings together the theatre team, practices, clinicians, pharmacy and finance.</p> },
  { q: 'Do we have to change our booking system?', a: <p>No. Staff import the authorised list and a hospital booker makes changes in your existing system. The booker checks the result against the hospital record before staff confirm a new date.</p> },
  { q: 'Who decides whether a patient is ready?', a: <p>Clinicians make the clinical decisions. CaseBaton brings their reviews together with funding, equipment, staffing and the patient’s permission to receive an earlier offer. Your team can see which checks still need attention.</p> },
  { q: 'What happens if the patient says no?', a: <p>The patient keeps their place. The clerk records the answer before making another offer for the same opening.</p> },
  { q: 'Can we try it without patient data?', a: <p>Yes. Walk through a fictional case in the application, including a missing hospital reply and a payment query. <a className="link" href="/pilot/">See how a facility pilot works</a>.</p> },
];

export default function Home() {
  return (
    <Page>
      <section className="hero" aria-labelledby="hero-title">
        <img className="theatre" src="/media/theatre.webp" alt="" fetchPriority="high" />
        <div className="wrap-wide">
          <p className="eyebrow">Elective theatre coordination</p>
          <h1 id="hero-title" className="rise">A patient cancels.<br /><span className="dim">Who gets the call?</span></h1>
          <p className="lead">CaseBaton helps theatre teams find a patient ready for an earlier date, verify the booking with the hospital and follow the case through to payment.</p>
          <div className="hero-actions">
            <Button href="/contact/" variant="light" size="lg" arrow>Book a walkthrough</Button>
            <Film />
          </div>
        </div>
      </section>

      <WorkspaceTour />

      <section className="story section" id="friday" aria-labelledby="friday-title">
        <div className="wrap split">
          <div data-reveal>
            <p className="eyebrow">A fictional cataract list</p>
            <h2 id="friday-title">It’s Friday afternoon.<br /><span className="dim">Monday just opened up.</span></h2>
            <p className="lead">Two patients now need an answer. One needs a new appointment. Another may be able to come in sooner.</p>
            <a href="/product/" className="text-link">Follow the booking <Arrow /></a>
          </div>
          <ol className="handoffs">
            {[
              ['13:20', 'Theatre manager', 'Assign someone to follow up with the first patient. Check that the room and team are still available.'],
              ['14:02', 'Theatre clerk', 'Review patients who asked for an earlier date. Check funding, lens and clinical reviews for Monday before offering the place.'],
              ['14:06', 'Hospital booker', 'The patient accepts. Change the hospital booking, then verify that Monday is booked and Wednesday is free.'],
              ['14:25', 'Theatre clerk', 'Check the contact instructions, confirm Monday with the patient and record the call for the next shift.'],
            ].map(([time, role, task]) => (
              <li key={time} data-reveal>
                <time className="ref">{time}</time>
                <div><h3>{role}</h3><p className="body">{task}</p></div>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="section wrap split cost" aria-labelledby="cost-title">
        <div data-reveal>
          <p className="eyebrow">Theatre time calculator</p>
          <h2 id="cost-title">How much staffed time <span className="dim">goes unused?</span></h2>
          <p className="body">Enter a typical week for your lists. The estimate covers 48 working weeks. Actual time recovered depends on staffing and patient readiness.</p>
          <a href="/notes/a-moved-date-is-not-an-extra-operation/" className="text-link">How to count extra operations <Arrow /></a>
        </div>
        <EmptySlotCalculator />
      </section>

      <section className="section wrap faq-layout" aria-labelledby="faq-title">
        <div className="faq-intro">
          <p className="eyebrow">Common questions</p>
          <h2 id="faq-title">For your <span className="dim">theatre team.</span></h2>
          <div className="faq-more"><a href="/security/" className="text-link">Review access and privacy <Arrow /></a></div>
        </div>
        <Faq items={questions} />
      </section>
    </Page>
  );
}

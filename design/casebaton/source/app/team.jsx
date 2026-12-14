import { setView } from './preview-link.mjs';
import { Reel } from './reel.jsx';
import { Scene } from './role-scenes.jsx';
import { h } from 'preact';
import { useState, useRef, useLayoutEffect } from 'preact/hooks';
import EmblaCarousel from 'embla-carousel';
import { Link, Tool, I, Face, demo, reduced, useMotion } from './ui.jsx';
import data from './example.mjs';
import { roleScreen, ViewShot } from './captures.jsx';

export const departments = [
  { title: 'Theatre team', icon: 'CalendarDays', roles: ['clerk', 'manager', 'booker', 'practice'] },
  { title: 'Clinical team', icon: 'Stethoscope', roles: ['surgeon', 'anaesthetist', 'pharmacy'] },
  { title: 'Business office', icon: 'Building2', roles: ['finance', 'admin'] },
];
export const roles = {
  clerk: {
    id: 'thandi',
    name: 'Theatre clerk',
    tag: 'Make the right call',
    title: 'Who do I call next?',
    description:
      'Thandi can confirm K.M.’s new date. J.R. needs a different call about a cancellation. Both tasks have an owner and a deadline.',
    short: 'clerk',
  },
  manager: {
    id: 'lerato',
    name: 'Theatre manager',
    tag: 'Check the team is in place',
    title: 'Can we use the 11:15 opening?',
    description:
      'The room is available. Lerato still needs to check the surgeon, anaesthesia team and recovery before the clerk can offer Tuesday.',
    short: 'manager',
  },
  booker: {
    id: 'sipho',
    name: 'Hospital booker',
    tag: 'Verify a change of date',
    title: 'Which date belongs to the patient?',
    description:
      'Sipho checked K.M.’s new booking, the old slot and the link between them. Only then could the clerk confirm Monday.',
    short: 'booker',
  },
  practice: {
    id: 'anele',
    name: 'Practice coordinator',
    tag: 'Follow up a cancellation',
    title: 'Who will find J.R. a new date?',
    description:
      'J.R. gave up Monday but kept a place on the waiting list. Anele’s follow-up stays open even if someone else takes that slot.',
    short: 'practice',
  },
  surgeon: {
    id: 'botha',
    name: 'Surgeon',
    tag: 'Review procedure and side',
    title: 'Has the surgeon checked the side?',
    description:
      'The imported list says left eye. Dr Botha still needs to check the clinical record and attach a reference for this case.',
    short: 'surgeon',
  },
  anaesthetist: {
    id: 'pillay',
    name: 'Anaesthetist',
    tag: 'Check the review date',
    title: 'Does the review cover Monday?',
    description:
      'The booking moved. Dr Pillay sees which date the earlier review covered and which case needs a fresh check.',
    short: 'anaesthesia',
  },
  pharmacy: {
    id: 'joseph',
    name: 'Pharmacy and stock',
    tag: 'Track the reserved lens',
    title: 'Will the lens arrive in time?',
    description:
      'Joseph can see the lens order and the time of the operation. A supplier estimate still needs a stock check.',
    short: 'stock',
  },
  finance: {
    id: 'marike',
    name: 'Finance reviewer',
    tag: 'Match operations to payments',
    title: 'Which completed cases were paid?',
    description:
      'Marike matches the theatre register to the ledger. An operation can be complete while its payment is still pending.',
    short: 'finance',
  },
  admin: {
    id: 'kabelo',
    name: 'Site administrator',
    tag: 'Review the audit history',
    title: 'Who changed the booking?',
    description:
      'Kabelo can trace the booking change and its verification in the audit history. The administrator role gives no access to the clinical record.',
    short: 'admin',
  },
};
function Slide({ role, active, preview, standalone }) {
  const Title = standalone ? 'h2' : 'h3';
  const ref = useRef(null),
    item = roles[role];
  useMotion(ref, active, active ? '.sheet' : '.none');
  return (
    <div class="team-slide" data-scene={role} aria-hidden={!active} ref={ref}>
      <Reel active={active} label={item.short} key={String(active)}>
        {(beat) => <Scene role={role} beat={beat} />}
      </Reel>
      <div class="slide-caption">
        <Title>{item.title}</Title>
        <p>{item.description}</p>
        <div class="role-actions">
          <Link cls="link" href={demo(role)} tabIndex={active ? 0 : -1}>
            Try the {item.short} demo
          </Link>
          <button
            type="button"
            class="see-role"
            tabIndex={active ? 0 : -1}
            onClick={() => preview(roleScreen[role])}
            aria-haspopup="dialog"
            aria-label={'View ' + item.name + ' workspace'}
          >
            <I name="Maximize2" size={15} />
            See workspace
          </button>
        </div>
      </div>
    </div>
  );
}
export function Teams({ initial = 'clerk', standalone = false }) {
  const [screen, preview] = useState(null);
  const [selected, setSelected] = useState(Object.hasOwn(roles, initial) ? initial : 'clerk');
  const group = departments.findIndex((d) => d.roles.includes(selected)),
    list = departments[group].roles;
  const current = list.indexOf(selected),
    track = useRef(null),
    swipe = useRef(null);
  const setRole = (id) => {
    if (standalone) setView('#/teams/' + id + '/');
    setSelected(id);
  };
  useLayoutEffect(() => {
    const carousel = EmblaCarousel(track.current, {
      startIndex: current,
      loop: false,
      align: 'start',
      duration: 23,
      watchFocus: false,
      skipSnaps: false,
      breakpoints: { '(prefers-reduced-motion: reduce)': { duration: 0 } },
    });
    swipe.current = carousel;
    carousel.on('select', () => setRole(list[carousel.selectedScrollSnap()]));
    return () => {
      carousel.destroy();
      swipe.current = null;
    };
  }, [group]);
  const move = (idx) => swipe.current?.scrollTo((idx + list.length) % list.length, reduced());
  const Heading = standalone ? 'h1' : 'h2';
  return (
    <section class={'teams team-wash' + (standalone ? ' standalone' : '')} id="teams">
      <div class="team-wrap">
        <div class="section-intro">
          <Heading>Who takes it from here?</Heading>
          <p>Follow the same theatre list from nine different desks.</p>
        </div>
        <div class="switcher team-groups" role="group" aria-label="Choose a team">
          {departments.map((d, j) => (
            <button
              key={j}
              type="button"
              aria-pressed={group === j}
              data-team={j}
              onClick={() => group !== j && setRole(d.roles[0])}
            >
              {d.title}
            </button>
          ))}
        </div>
        <div class="team-frame">
          <div class="team-roster" role="group" aria-label="Choose a role">
            {list.map((role, j) => {
              const r = roles[role];
              return (
                <button
                  data-role={role}
                  key={role}
                  type="button"
                  aria-pressed={role === selected}
                  onClick={() => move(j)}
                  aria-label={r.name}
                  title={data.persons[r.id].name}
                >
                  <Face id={r.id} size={46} />
                  <div>
                    <b>{r.name}</b>
                    <span>{r.tag}</span>
                  </div>
                  <I name="ChevronRight" size={16} />
                </button>
              );
            })}
          </div>
          <div class="team-stage" role="region" aria-label="Team examples">
            <div class="swipe" ref={track}>
              <div class="track">
                {list.map((role) => (
                  <Slide
                    standalone={standalone}
                    key={role}
                    role={role}
                    active={role === selected}
                    preview={preview}
                  />
                ))}
              </div>
            </div>
            <div class="team-move">
              <Tool label="Previous role" icon="ChevronLeft" onClick={() => move(current - 1)} />
              <small>
                0{current + 1} / 0{list.length}
              </small>
              <Tool label="Next role" icon="ChevronRight" onClick={() => move(current + 1)} />
            </div>
            <div class="sr" role="status">
              {roles[selected].name} · {roles[selected].title}
            </div>
          </div>
        </div>
      </div>
      {screen && <ViewShot name={screen} close={() => preview(null)} />}
    </section>
  );
}

import { h, Fragment } from 'preact';
import { useState, useRef, useEffect, useLayoutEffect } from 'preact/hooks';
import {
  I,
  Button,
  Link,
  Tool,
  Face,
  Stack,
  Mark,
  Dialog,
  useMotion,
  useQuery,
  reduced,
  demo,
} from './ui.jsx';
import { Popover } from './popover.jsx';
import data from './example.mjs';
import {
  start,
  reduce,
  canProceed,
  canVisitChapter,
  jump,
  advance,
  chapters,
  chapterIndex,
} from './flow.mjs';
import { TheatreWeek, PhoneSlot, SlotPopover, Exchange } from './calendar.jsx';

const reasons = ['Ready to offer', 'Funding', 'Anaesthesia', 'Transport', 'Not opted in'];
const more = [
  null,
  ['Anele D.', 'anele', 'Check whether the scheme can authorise an earlier admission.'],
  ['Dr R. Pillay', 'pillay', 'Review the anaesthetic plan before this case can be considered.'],
  ['Thandi M.', 'thandi', 'Confirm a lift that gets B.N. to the hospital in time.'],
  ['Thandi M.', 'thandi', 'Leave I.W. off the earlier-date call list.'],
];
const fields = ['Procedure and side', 'Anaesthesia', 'Funding', 'Lens reserved'];
const people = ['botha', 'pillay', 'anele', 'joseph'];
const proof = [
  ['destination', 'Monday booked', '16 Mar · 08:00'],
  ['origin', 'Wednesday released', '18 Mar · 10:30'],
  ['linked', 'Same booking change', 'The hospital links both entries to N.D.'],
];
const labelForDate = {
  opening: 'One opening in Theatre 2',
  readiness: 'N.D. is ready for Monday',
  unavailable: 'Unavailable for Monday',
  answer: 'An earlier date for N.D.',
  declined: 'Wednesday stays booked',
  hospital: 'Check the hospital record',
  missing: 'Both places stay on hold',
  calls: 'Follow up with both patients',
};
function Assigned({ person, text }) {
  return (
    <div class="assignee">
      <Face id={person} size={24} />
      {data.persons[person].name} <span>·</span> {text}
    </div>
  );
}
function Opener({ act }) {
  return (
    <>
      <div>
        <h3>Who can take this slot?</h3>
        <p class="when">
          Mon 16 Mar, 08:00 <span>·</span> 45 minutes
        </p>
      </div>
      <div class="choices">
        {data.people.map(({ initials, id }, j) => (
          <button
            type="button"
            key={id}
            class={'choice ' + (j === 0 ? 'ready' : '')}
            onClick={() => act('select', { id })}
          >
            <strong>{id}</strong>
            <span>{initials}</span>
            <span class={'why ' + (j === 0 ? 'green' : j === 4 ? '' : 'amber')}>
              <I name={j === 0 ? 'CircleCheck' : j === 4 ? 'CircleMinus' : 'Clock3'} size={15} stroke={2} />
              {reasons[j]}
            </span>
            <I name="ChevronRight" size={15} />
          </button>
        ))}
      </div>
      <Button icon="ArrowRight" cls="go primary main-action" onClick={() => act('select', { id: 'CB-024' })}>
        Review offer for N.D.
      </Button>
    </>
  );
}
function Ready({ act, show }) {
  return (
    <>
      <div>
        <h3>N.D. can take Monday.</h3>
        <p class="when">CB-024 · Waiting since {data.people[0].waitingSince}</p>
      </div>
      <div class="checklist">
        {data.checks.map((check, j) => (
          <button
            type="button"
            key={check.kind}
            class="read-check"
            aria-haspopup="dialog"
            onClick={(e) => show({ kind: 'check', anchor: e.currentTarget, check, j })}
          >
            <I name="CircleCheck" size={16} />
            <b>{fields[j]}</b>
            <Face id={people[j]} size={25} />
            <span>{check.verifier}</span>
            <I name="ChevronRight" size={14} />
          </button>
        ))}
      </div>
      <div class="opt-in green">
        <I name="CheckCheck" size={17} />
        Opted in to earlier dates · Priority 1
      </div>
      <div class="pair-btn">
        <Tool label="Back to list" icon="ArrowLeft" onClick={() => act('back')} />
        <Button cls="go primary" icon="ArrowRight" onClick={() => act('offer')}>
          Continue to offer
        </Button>
      </div>
    </>
  );
}
function Unavailable({ story, act }) {
  const j = data.people.findIndex((p) => p.id === story.id),
    p = data.people[j],
    [name, person, task] = more[j];
  return (
    <>
      <div>
        <h3>{p.initials} can’t take this slot.</h3>
        <p class="when">
          {p.id} · {p.booking || 'Waiting list'}
        </p>
      </div>
      <div class={'message ' + (p.optIn ? 'apricot' : 'slate')}>
        <b>
          <I name={p.optIn ? 'Clock3' : 'CircleMinus'} size={17} />
          {reasons[j]}
        </b>
        <p>{p.reason}.</p>
      </div>
      <div class="job-owner">
        <Face id={person} size={35} />
        <div>
          <b>{name}</b>
          <p>{task}</p>
        </div>
      </div>
      <Button cls="go ghost" icon="ArrowLeft" lead onClick={() => act('back')}>
        Back to list
      </Button>
    </>
  );
}
function Answer({ act }) {
  return (
    <>
      <div>
        <h3>An earlier date for N.D.</h3>
        <Assigned person="thandi" text="Theatre clerk" />
      </div>
      <div class="date-switch">
        {[
          ['Wed 18 Mar', '10:30 – 11:15', 'Current'],
          ['Mon 16 Mar', '08:00 – 08:45', '2 days earlier'],
        ].map(([day, hour, desc], j) => (
          <div class={'date-option ' + (j ? 'proposed' : '')}>
            <I name={j ? 'CalendarPlus' : 'CalendarDays'} size={21} />
            <div>
              <b>{day}</b>
              <small>{hour}</small>
            </div>
            <span>{desc}</span>
          </div>
        ))}
        <span class="down">
          <I name="ArrowDown" size={15} />
        </span>
      </div>
      <div>
        <h4>How does N.D. answer?</h4>
        <p class="when">Try either response in this example.</p>
      </div>
      <div class="pair-btn">
        <Button cls="go ghost" onClick={() => act('no')}>
          Declines
        </Button>
        <Button cls="go primary" onClick={() => act('yes')}>
          Accepts
        </Button>
      </div>
    </>
  );
}
function Declined({ act }) {
  return (
    <>
      <div>
        <h3>Wednesday stays booked.</h3>
        <p class="when">N.D. declined the earlier date.</p>
      </div>
      <div class="message sea">
        <b>
          <I name="CalendarCheck2" />
          Wed 18 Mar · 10:30
        </b>
        <p>N.D. keeps the original booking. Monday is open again.</p>
      </div>
      <div class="job-owner">
        <Face id="anele" size={34} />
        <div>
          <b>J.R. still needs a new date.</b>
          <p>Anele follows up by Monday at 12:00.</p>
        </div>
      </div>
      <Button cls="go ghost" icon="RotateCcw" lead onClick={() => act('back')}>
        Try another answer
      </Button>
    </>
  );
}
function Hospital({ story, act }) {
  return (
    <>
      <div>
        <h3>Check both bookings.</h3>
        <Assigned person="sipho" text="Hospital booker" />
      </div>
      <div class="proof">
        {proof.map(([key, title, sub]) => (
          <label key={key} class={story.proof[key] ? 'verified' : ''}>
            <input type="checkbox" checked={story.proof[key]} onChange={() => act('check', { key })} />
            <span>
              <b>{title}</b>
              <small>{sub}</small>
            </span>
            {story.proof[key] && <I name="Check" size={17} />}
          </label>
        ))}
      </div>
      <button type="button" class="no-reply" onClick={() => act('missing')}>
        <I name="Clock3" size={15} />
        No hospital reply?
        <I name="ChevronRight" size={14} />
      </button>
      <Button cls="go primary" icon="ArrowRight" disabled={!canProceed(story)} onClick={() => act('calls')}>
        Show callbacks
      </Button>
    </>
  );
}
function Missing({ act }) {
  return (
    <>
      <div>
        <h3>Both places stay on hold.</h3>
        <Assigned person="sipho" text="Hospital booker" />
      </div>
      <div class="message apricot">
        <b>
          <I name="Clock3" />
          Waiting for the hospital
        </b>
        <p>
          The hospital may have saved the change. Sipho needs to check the record before anyone tries again.
        </p>
      </div>
      <p class="standalone">No date to confirm for N.D. yet. J.R.’s follow-up stays with the practice.</p>
      <Button cls="go ghost" icon="RefreshCw" lead onClick={() => act('retry')}>
        Check again
      </Button>
    </>
  );
}
function Calls({ act }) {
  return (
    <>
      <div>
        <h3>Two patients to call.</h3>
        <Assigned person="thandi" text="Theatre clerk" />
      </div>
      <div class="message sea">
        <b>
          <I name="PhoneOutgoing" size={17} />
          N.D. · Confirm Monday
        </b>
        <p>Check permission and the recipient before confirming 08:00.</p>
      </div>
      <div class="message ice">
        <b>
          <I name="Phone" size={17} />
          J.R. · Call by {data.release.callDue}
        </b>
        <p>J.R. keeps their place on the list.</p>
        <div class="followup">
          <Face id="anele" size={25} />
          Anele to arrange a new date
        </div>
      </div>
      <div class="pair-btn">
        <Tool label="Start again" icon="RotateCcw" onClick={() => act('reset')} />
        <Link cls="go primary" href={demo('clerk')}>
          Open the clerk demo
        </Link>
      </div>
    </>
  );
}
const panels = {
  opening: Opener,
  readiness: Ready,
  unavailable: Unavailable,
  answer: Answer,
  declined: Declined,
  hospital: Hospital,
  missing: Missing,
  calls: Calls,
};
function Side({ story, act, show }) {
  const ref = useRef(),
    Panel = panels[story.view];
  useMotion(ref, story.view, ':scope > *');
  return (
    <div class="side" data-view={story.view} key={story.view} ref={ref} tabIndex="-1">
      <Panel {...{ story, act, show }} />
    </div>
  );
}
// Keep follow-up for J.R. visible even while the other booking is held.
function currentTask(story) {
  switch (story.view) {
    case 'unavailable': {
      const j = data.people.findIndex((p) => p.id === story.id);
      return more[j].slice(1);
    }
    case 'readiness':
      return ['thandi', 'Check that N.D. can come on Monday.'];
    case 'answer':
      return ['thandi', 'Offer the earlier date to N.D.'];
    case 'declined':
      return ['thandi', 'Keep Wednesday booked and review the list again.'];
    case 'missing':
      return ['sipho', 'Check both dates before trying the change again.'];
    case 'hospital':
      return [
        'sipho',
        canProceed(story)
          ? 'Pass the verified change back to Thandi.'
          : 'Check both dates and match the hospital entries.',
      ];
    case 'calls':
      return ['thandi', 'Check permission, then confirm Monday with N.D.'];
    default:
      return ['thandi', 'Review the reserve list for Monday at 08:00.'];
  }
}
function Detail({ meta, close, story }) {
  if (meta.kind === 'check') {
    const { check, j } = meta;
    return (
      <Popover anchor={meta.anchor} title={fields[j]} close={close}>
        <div class="pop-day">CB-024 · N.D.</div>
        <div class="pop-person">
          <Face id={people[j]} />
          <div>
            <strong>{check.verifier}</strong>
            <small>{check.source}</small>
          </div>
        </div>
        <p>{check.summary}.</p>
        <div class="pop-meta">
          <span>Valid for</span>
          <b>{check.validFor}</b>
        </div>
      </Popover>
    );
  }
  if (meta.kind === 'staff') {
    const [owner, task] = currentTask(story);
    return (
      <Popover anchor={meta.anchor} title="Theatre team" close={close}>
        <div class="pop-day">{data.place}</div>
        <div class="current-task">
          <Face id={owner} size={35} />
          <div>
            <strong>{data.persons[owner].name}</strong>
            <small>{data.persons[owner].title}</small>
            <p>{task}</p>
          </div>
        </div>
        <div class="also-due">
          <b>J.R. still needs a new date</b>
          <p>
            Thandi calls by {data.release.callDue} on Friday. {data.release.dateOwner} follows up by{' '}
            {data.release.dateDue}.
          </p>
        </div>
        {['thandi', 'lerato', 'sipho']
          .filter((id) => id !== owner)
          .map((id) => (
            <div class="pop-person">
              <Face id={id} size={34} />
              <div>
                <strong>{data.persons[id].name}</strong>
                <small>{data.persons[id].title}</small>
              </div>
            </div>
          ))}
      </Popover>
    );
  }
  return <SlotPopover meta={meta} close={close} />;
}
const nextTime = (s) =>
  s.view === 'hospital'
    ? Object.values(s.proof).some(Boolean)
      ? 1200
      : 2300
    : s.view === 'opening'
      ? 3000
      : 4300;
export function Desk({ initialStep = 0, children }) {
  const [story, set] = useState(() => jump(initialStep)),
    [meta, details] = useState(null),
    [playing, play] = useState(false),
    [large, enlarge] = useState(false);
  const mobile = useQuery('(max-width: 899px)'),
    tablet = useQuery('(min-width: 700px) and (max-width: 899px)'),
    frame = useRef(null),
    ref = useRef(null),
    focus = useRef(false);
  const index = chapterIndex[story.view],
    time = nextTime(story);
  const quiet = useQuery('(prefers-reduced-motion: reduce)');
  const [intro, animateIntro] = useState(() => (!quiet && !initialStep ? 'waiting' : null));
  const settle = () => {
    if (intro) animateIntro(null);
  };
  // The one-off release only plays in view. User input always takes precedence.
  useEffect(() => {
    if (quiet) {
      settle();
      return;
    }
    if (intro === 'waiting') {
      const calendar = frame.current?.querySelector('.calendar-wrap');
      const observer = new IntersectionObserver(
        ([entry]) => {
          if (entry.intersectionRatio >= 0.25)
            animateIntro((previous) => (previous === 'waiting' ? 'running' : previous));
        },
        { threshold: 0.25 },
      );
      observer.observe(calendar);
      return () => observer.disconnect();
    }
    if (intro === 'running') {
      const timer = setTimeout(settle, 2700);
      return () => clearTimeout(timer);
    }
  }, [intro, quiet, mobile]);
  const clear = () => {
    play(false);
    details(null);
  };
  const show = (m) => {
    play(false);
    details(m);
  };
  const open = (anchor, record, state) => show({ kind: 'slot', anchor, record, state });
  const act = (type, props = {}) => {
    clear();
    focus.current = type !== 'check';
    set((s) => reduce(s, { type, ...props }));
  };
  const select = (j) => {
    if (!canVisitChapter(story, j)) return;
    clear();
    if (j !== index || ['declined', 'missing'].includes(story.view)) set(jump(j));
  };
  const restore = useRef(false);
  const toggle = () => {
    restore.current = large;
    details(null);
    enlarge(!large);
    play(false);
  };
  useLayoutEffect(() => {
    if (!large && restore.current) {
      restore.current = false;
      frame.current?.querySelector('[data-expand]')?.focus({ preventScroll: true });
    }
  }, [large]);
  const togglePlay = () => {
    if (!playing && ['unavailable', 'missing', 'declined', 'calls'].includes(story.view)) set(start());
    details(null);
    play(!playing);
  };
  useLayoutEffect(() => {
    if (!focus.current) return;
    focus.current = false;
    const area = ref.current?.querySelector('.side');
    area?.focus({ preventScroll: true });
    if (!area) return;
    const bounds = area.getBoundingClientRect();
    if (bounds.top < 82 || bounds.bottom > innerHeight - 12)
      area.scrollIntoView({ behavior: reduced() ? 'instant' : 'smooth', block: 'center' });
  }, [story.view]);
  useEffect(() => {
    if (!playing) return;
    if (story.view === 'calls') {
      play(false);
      return;
    }
    const id = setTimeout(() => set(advance), time);
    const pause = () => {
      if (document.hidden) play(false);
    };
    document.addEventListener('visibilitychange', pause);
    return () => {
      clearTimeout(id);
      document.removeEventListener('visibilitychange', pause);
    };
  }, [playing, story]);
  useEffect(() => {
    details(null);
  }, [mobile]);
  useEffect(() => {
    if (!playing || large || !frame.current) return;
    const ob = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting) play(false);
    });
    ob.observe(frame.current);
    return () => ob.disconnect();
  }, [playing, large]);
  const [owner] = currentTask(story);
  const body = (
    <div
      data-theatre=""
      data-intro={intro}
      onPointerDown={settle}
      onFocusIn={settle}
      onKeyDown={settle}
      class={'desk' + (large ? ' big' : '')}
      ref={ref}
      role="region"
      aria-label="Interactive example with fictional records"
    >
      <div class="desk-head">
        <span class="cal-icon">
          <Mark size={32} />
        </span>
        <h2>Theatre 2</h2>
        <span class="range">16 – 18 March 2026</span>
        <button
          type="button"
          class="staff-btn"
          aria-label={`Theatre team · With ${data.persons[owner].name}`}
          aria-haspopup="dialog"
          onClick={(e) => show({ kind: 'staff', anchor: e.currentTarget })}
        >
          <Stack
            size={mobile ? 28 : 33}
            ids={['lerato', 'sipho', 'thandi']
              .filter((id) => id !== owner)
              .slice(-2)
              .concat(owner)}
          />
          <span class="active-owner" key={owner}>
            With {data.persons[owner].name}
          </span>
          <I name="ChevronDown" size={14} />
        </button>
        <div class="head-tools">
          <Tool label="Reset example" icon="RotateCcw" onClick={() => act('reset')} />
          <Tool
            data-expand=""
            label={large ? 'Close full view' : 'Expand example'}
            icon={large ? 'Minimize2' : 'Maximize2'}
            onClick={toggle}
          />
        </div>
      </div>
      <div class="desk-main">
        <div class="calendar-wrap">
          {mobile ? (
            <PhoneSlot story={story} open={open} expanded={large || tablet} onDayChange={clear} />
          ) : (
            <TheatreWeek story={story} open={open} />
          )}
        </div>
        <div class="side-wrap">
          <Side key={story.view} {...{ story, act, show }} />
        </div>
      </div>
      <div class="sequence">
        <button class="start" onClick={togglePlay} type="button">
          <I name={playing ? 'CirclePause' : 'CirclePlay'} size={21} />
          {playing
            ? 'Pause'
            : ['unavailable', 'missing', 'declined', 'calls'].includes(story.view)
              ? 'Replay tour'
              : 'Play walkthrough'}
        </button>
        <div
          class="stages"
          role="group"
          aria-label="Example steps. Choose a response before the hospital check and verify both dates before callbacks."
        >
          {chapters.map((title, j) => (
            <button
              type="button"
              key={j}
              disabled={!canVisitChapter(story, j)}
              title={
                canVisitChapter(story, j)
                  ? title
                  : story.view === 'unavailable'
                    ? 'Return to the list and select a ready patient'
                    : j === 4
                      ? 'Verify the booking and release to see callbacks'
                      : 'Choose an answer to the offer'
              }
              onClick={() => select(j)}
              aria-current={j === index ? 'step' : null}
              aria-label={'Preview step ' + (j + 1) + ', ' + title}
            >
              <em></em>
              <span>{title}</span>
            </button>
          ))}
        </div>
        <span class="step-counter">0{index + 1} / 05</span>
        {playing && (
          <span
            class="progress-line"
            key={story.view + JSON.stringify(story.proof)}
            style={{ animationDuration: time + 'ms' }}
          />
        )}
      </div>
      <span class="sr" role="status">
        {labelForDate[story.view]}
      </span>
      {meta && <Detail meta={meta} story={story} close={() => details(null)} />}
    </div>
  );
  return (
    <>
      {children && (
        <div class="intro">
          {children}
          <Exchange
            story={story}
            open={(...args) => {
              settle();
              open(...args);
            }}
          />
        </div>
      )}
      <div class="theatre-unit" ref={frame}>
        {large ? (
          <>
            <div class="desk-placeholder" />
            <Dialog cls="big-desk" title="Theatre 2 · Fictional records" top={false} close={toggle}>
              {body}
            </Dialog>
          </>
        ) : (
          <div class="shell">{body}</div>
        )}
        <div class="demo-caption">
          Interactive example <span>·</span> Fictional records
        </div>
      </div>
    </>
  );
}

import { useEffect, useId, useRef, useState, type CSSProperties } from 'react';
import { AppFrame, screens, type ScreenId } from '../screens/Screens';

/* ---------- Pinned walkthrough: the light follows the baton ----------
   Four owners hang above the screen like theatre lamps. As the page
   scrolls, a bead of light travels the rail, the lamp it reaches comes
   on and throws a beam onto the screen, and the clock runs through
   Friday afternoon. Scroll position drives it directly (no timers), so
   it is exact, reversible and still for reduced motion. */

export type Step = {
  id: ScreenId; n: string; tag: string; owner: string; time: string;
  title: string; body: string; points: string[];
};

const minutes = (t: string) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
const clock = (raw: number) => { const m = Math.round(raw); return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; };

export function Walkthrough({ steps }: { steps: Step[] }) {
  const [active, setActive] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const refs = useRef<(HTMLElement | null)[]>([]);
  const time = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const times = steps.map((s) => minutes(s.time));
    let frame = 0;
    let last = -1;
    const update = () => {
      frame = 0;
      // Continuous progress 0..n-1: where the viewport's middle sits
      // between the centres of consecutive step cards.
      const mid = window.innerHeight * 0.5;
      const centres = refs.current.map((r) => { const b = r!.querySelector('.walk-card')!.getBoundingClientRect(); return b.top + b.height / 2; });
      let p = 0;
      if (mid >= centres[centres.length - 1]) p = centres.length - 1;
      else if (mid > centres[0]) {
        const i = centres.findIndex((c, k) => mid >= c && mid < centres[k + 1]);
        p = i + (mid - centres[i]) / (centres[i + 1] - centres[i]);
      }
      el.style.setProperty('--p', String(p / (steps.length - 1)));
      const i = Math.floor(p), f = p - i;
      const m = i >= times.length - 1 ? times[times.length - 1] : times[i] + (times[i + 1] - times[i]) * f;
      if (time.current) time.current.textContent = clock(m);
      const now = Math.min(steps.length - 1, Math.round(p));
      if (now !== last) { last = now; setActive(now); }
    };
    const onScroll = () => { if (!frame) frame = requestAnimationFrame(update); };
    update();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    return () => { window.removeEventListener('scroll', onScroll); window.removeEventListener('resize', onScroll); cancelAnimationFrame(frame); };
  }, [steps]);

  return (
    <div className="walk" ref={root} style={{ '--n': steps.length, '--a': active } as CSSProperties}>
      <div className="walk-steps">
        {steps.map((step, i) => {
          const Screen = screens[step.id];
          return (
            <article key={step.id} ref={(el) => { refs.current[i] = el; }} className={`walk-step ${active === i ? 'is-active' : ''}`}>
              <div className="walk-card">
                <span className="pill pill-signal"><span className="num">{step.n}</span>{step.tag}</span>
                <h3>{step.title}</h3>
                <p className="walk-owner"><span className="walk-owner-lamp" aria-hidden="true" />Owner<strong>{step.owner}</strong><span className="ref">Fri {step.time}</span></p>
                <p className="body small">{step.body}</p>
                <ul className="walk-points">
                  {step.points.map((point) => <li key={point}>{point}</li>)}
                </ul>
              </div>
              <div className="walk-inline">
                <AppFrame active={step.id}><Screen /></AppFrame>
              </div>
            </article>
          );
        })}
      </div>
      <div className="walk-stage" aria-hidden="true">
        <div className="walk-sticky">
          <div className="walk-gantry">
            <p className="walk-clock">
              <span>Friday 6 March</span>
              <span className="walk-clock-time ref" ref={time}>{steps[0].time}</span>
              <span className="walk-holder">Baton with <strong>{steps[active].owner}</strong></span>
            </p>
            <div className="walk-rail">
              <span className="walk-rail-lit" />
              <span className="walk-bead" />
              {steps.map((step, i) => (
                <span key={step.id} className={`walk-lamp ${i === active ? 'is-on' : ''} ${i < active ? 'is-done' : ''}`} style={{ '--i': i } as CSSProperties}>
                  <span className="walk-lamp-head" />
                  <span className="walk-lamp-label">{step.owner}<span className="ref">{step.time}</span></span>
                </span>
              ))}
            </div>
          </div>
          <div className="walk-scene">
            <span className="walk-beam" />
            <div className="walk-frames">
              {steps.map((step, i) => {
                const Screen = screens[step.id];
                return (
                  <div key={step.id} className={`walk-frame ${active === i ? 'is-active' : ''}`}>
                    <AppFrame active={step.id} label={`${step.title} (fictional case data)`}><Screen /></AppFrame>
                  </div>
                );
              })}
              <span className="walk-pool" />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ---------- The same Friday, twice ----------
   One timeline with a switch. Without CaseBaton the lamps are dead and
   each moment falls through; with it, every handoff has a lit lamp and
   a named owner. Light means someone owns it. */

export type FridayEvent = { time: string; title: string; body: string; owner?: string };

export function SameFriday({ without, withIt, outcomes }: {
  without: FridayEvent[];
  withIt: FridayEvent[];
  outcomes: { without: string; with: string };
}) {
  const [on, setOn] = useState(false);
  const events = on ? withIt : without;
  const board = useId();
  return (
    <div className={`friday ${on ? 'is-on' : 'is-off'}`}>
      <div className="friday-switch" role="group" aria-label="Show the Friday">
        <button type="button" aria-pressed={!on} aria-controls={board} onClick={() => setOn(false)}>Without CaseBaton</button>
        <button type="button" aria-pressed={on} aria-controls={board} onClick={() => setOn(true)}>With CaseBaton</button>
      </div>
      <div id={board} className="friday-board" aria-live="polite" style={{ '--n': events.length } as CSSProperties}>
        <div className="friday-rail" aria-hidden="true">
          {events.map((e, i) => <span key={`${on}-${e.time}`} className="friday-lamp" style={{ '--i': i } as CSSProperties} />)}
        </div>
        <ol className="friday-events">
          {events.map((e, i) => (
            <li key={`${on}-${e.time}`} className="friday-event" style={{ '--i': i } as CSSProperties}>
              <span className="friday-beam" aria-hidden="true" />
              <p className="friday-time ref">{e.time}</p>
              <h3 className="friday-title">{e.title}</h3>
              <p className="friday-body">{e.body}</p>
              <p className="friday-owner">Owner <strong>{e.owner ?? 'nobody'}</strong></p>
            </li>
          ))}
        </ol>
        <p className="friday-outcome">{on ? outcomes.with : outcomes.without}</p>
      </div>
    </div>
  );
}

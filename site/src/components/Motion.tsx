import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { AppFrame, screens, type ScreenId } from '../screens/Screens';
import { Icon, type IconName } from './Icon';

/* ---------- Words that light up as the statement scrolls past ---------- */

export function ScrollWords({ text, className = '', as: Tag = 'p' }: { text: string; className?: string; as?: 'p' | 'h2' }) {
  const ref = useRef<HTMLElement>(null);
  const words = text.split(' ');

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const spans = [...el.querySelectorAll<HTMLElement>('.sw')];
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) { spans.forEach((s) => (s.style.opacity = '1')); return; }
    let frame = 0;
    const update = () => {
      frame = 0;
      const rect = el.getBoundingClientRect();
      const vh = window.innerHeight;
      // 0 when the block enters at 85% of the viewport, 1 by 35%.
      const progress = Math.min(1, Math.max(0, (vh * 0.85 - rect.top) / (vh * 0.5 + rect.height * 0.5)));
      const lit = progress * spans.length;
      spans.forEach((span, i) => { span.style.opacity = String(0.16 + 0.84 * Math.min(1, Math.max(0, lit - i))); });
    };
    const onScroll = () => { if (!frame) frame = requestAnimationFrame(update); };
    update();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    return () => { window.removeEventListener('scroll', onScroll); window.removeEventListener('resize', onScroll); cancelAnimationFrame(frame); };
  }, []);

  return (
    <Tag ref={ref as never} className={`scroll-words ${className}`} aria-label={text}>
      {words.map((word, i) => <span key={i} className="sw" aria-hidden="true">{word}{i < words.length - 1 ? ' ' : ''}</span>)}
    </Tag>
  );
}

/* ---------- The unlit rail: the same Friday without an owner ----------
   The walkthrough's rail, switched off. A dim bead crosses the weekend;
   at each moment the rail is broken, the bead falls through, and the
   lamp above flickers once and dies. Scroll drives it directly. */

export type Moment = { time: string; at: number; title: string; body: string };

// Rail positions and the minute (from Friday 00:00) shown at each.
const RAIL_START = 800;        // Fri 13:20
const RAIL_END = 3 * 1440 + 450; // Mon 07:30
const SPOTS = [1 / 6, 1 / 2, 5 / 6];
const GAP = 0.035;
const DAYS = ['Fri', 'Sat', 'Sun', 'Mon'];
const stamp = (m: number) => { const r = Math.round(m); const d = Math.floor(r / 1440); const t = r % 1440; return `${DAYS[d]} ${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`; };

export function DarkRail({ moments }: { moments: Moment[] }) {
  const root = useRef<HTMLDivElement>(null);
  const time = useRef<HTMLSpanElement>(null);
  const owner = useRef<HTMLElement>(null);
  const [reached, setReached] = useState(0);

  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const knots: [number, number][] = [[0, RAIL_START], ...SPOTS.map((x, i): [number, number] => [x, moments[i].at]), [1, RAIL_END]];
    let frame = 0;
    let last = -1;
    const update = () => {
      frame = 0;
      const r = el.getBoundingClientRect();
      const vh = window.innerHeight;
      // 0 as the rail reaches 80% of the viewport, 1 as it reaches 30%.
      const p = Math.min(1, Math.max(0, (vh * 0.8 - r.top) / (vh * 0.5)));
      el.style.setProperty('--p', String(p));
      const k = Math.max(0, knots.findIndex(([x], j) => p >= x && p <= (knots[j + 1]?.[0] ?? 1)));
      const [x0, m0] = knots[k], [x1, m1] = knots[Math.min(k + 1, knots.length - 1)];
      const m = x1 === x0 ? m1 : m0 + (m1 - m0) * ((p - x0) / (x1 - x0));
      if (time.current) time.current.textContent = stamp(m);
      const near = SPOTS.findIndex((x) => Math.abs(p - x) < GAP);
      // Fall through a gap: drop and fade, then reappear past it.
      const d = near >= 0 ? 1 - Math.abs(p - SPOTS[near]) / GAP : 0;
      el.style.setProperty('--drop', String(d));
      if (owner.current) { owner.current.textContent = near >= 0 ? 'nobody' : 'unclear'; owner.current.classList.toggle('is-none', near >= 0); }
      const now = SPOTS.filter((x) => p >= x - GAP).length;
      if (now !== last) { last = now; setReached(now); }
    };
    const onScroll = () => { if (!frame) frame = requestAnimationFrame(update); };
    update();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    return () => { window.removeEventListener('scroll', onScroll); window.removeEventListener('resize', onScroll); cancelAnimationFrame(frame); };
  }, [moments]);

  return (
    <div className="dark-rail" ref={root}>
      <div className="dr-gantry" aria-hidden="true">
        <p className="dr-clock">
          <span className="dr-clock-time ref" ref={time}>{stamp(RAIL_START)}</span>
          <span className="dr-owner">Owner: <strong ref={owner}>unclear</strong></span>
        </p>
        <div className="dr-rail">
          {[0, 1, 2, 3].map((seg) => (
            <span key={seg} className="dr-seg" style={{ '--a': seg === 0 ? 0 : SPOTS[seg - 1] + GAP, '--b': seg === 3 ? 1 : SPOTS[seg] - GAP } as CSSProperties} />
          ))}
          <span className="dr-bead" />
          {SPOTS.map((x, i) => (
            <span key={x} className={`dr-lamp ${i < reached ? 'is-dead' : ''}`} style={{ '--x': x } as CSSProperties} />
          ))}
          <span className="dr-end ref">Mon 07:30 · list starts</span>
        </div>
      </div>
      <div className="moments">
        {moments.map((m, i) => (
          <article className={`moment ${i < reached ? 'is-reached' : ''}`} key={m.title}>
            <p className="moment-time ref">{m.time}</p>
            <h3 className="h3">{m.title}</h3>
            <p className="body small">{m.body}</p>
          </article>
        ))}
      </div>
    </div>
  );
}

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
              <span>Friday 13 March</span>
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

/* ---------- Feature carousel ---------- */

export type Feature = { icon: IconName; title: string; body: string; tint: string; visual: ReactNode; href: string };

export function Carousel({ items }: { items: Feature[] }) {
  const track = useRef<HTMLUListElement>(null);
  const [page, setPage] = useState(0);
  const [pages, setPages] = useState(1);

  useEffect(() => {
    const el = track.current;
    if (!el) return;
    const measure = () => {
      const max = el.scrollWidth - el.clientWidth;
      if (el.clientWidth <= 0 || max <= 4) { setPages(1); setPage(0); return; }
      const n = Math.min(items.length, Math.max(2, Math.ceil(el.scrollWidth / el.clientWidth)));
      setPages(n);
      setPage(Math.min(n - 1, Math.round((el.scrollLeft / max) * (n - 1))));
    };
    measure();
    el.addEventListener('scroll', measure, { passive: true });
    window.addEventListener('resize', measure);
    return () => { el.removeEventListener('scroll', measure); window.removeEventListener('resize', measure); };
  }, [items.length]);

  const go = (dir: number) => {
    const el = track.current;
    if (!el) return;
    const card = el.querySelector<HTMLElement>('.feat');
    const step = card ? card.offsetWidth + 12 : el.clientWidth * 0.8;
    el.scrollBy({ left: dir * step, behavior: 'smooth' });
  };

  return (
    <div className="carousel">
      <ul className="carousel-track" ref={track} aria-label="Product features">
        {items.map((item) => (
          <li key={item.title} className="carousel-item">
            <a className="feat" href={item.href} style={{ '--tint': item.tint } as CSSProperties}>
              <div className="feat-visual" aria-hidden="true">{item.visual}</div>
              <div className="feat-text">
                <p className="feat-title"><Icon name={item.icon} size={14} />{item.title}</p>
                <p className="feat-body">{item.body}</p>
              </div>
            </a>
          </li>
        ))}
      </ul>
      <div className="carousel-controls">
        <button type="button" className="carousel-btn" onClick={() => go(-1)} aria-label="Previous features" disabled={page === 0}>
          <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><path d="M10 3.5 5.5 8l4.5 4.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
        </button>
        <div className="carousel-dots" aria-hidden="true">
          {Array.from({ length: pages }, (_, i) => <span key={i} className={i === page ? 'is-active' : ''} />)}
        </div>
        <button type="button" className="carousel-btn" onClick={() => go(1)} aria-label="Next features" disabled={page >= pages - 1}>
          <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><path d="M6 3.5 10.5 8 6 12.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
        </button>
      </div>
    </div>
  );
}

/* ---------- Marquee ---------- */

export function Marquee({ items, label }: { items: string[]; label: string }) {
  return (
    <div className="marquee">
      <p className="marquee-label micro">{label}</p>
      <div className="marquee-mask" aria-hidden="true">
        <div className="marquee-track">
          {[...items, ...items].map((item, i) => <span key={i}>{item}</span>)}
        </div>
      </div>
      <ul className="sr-only">{items.map((item) => <li key={item}>{item}</li>)}</ul>
    </div>
  );
}

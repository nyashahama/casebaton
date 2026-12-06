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

/* ---------- Pinned walkthrough: steps scroll, the screen stays ---------- */

export type Step = { id: ScreenId; n: string; tag: string; title: string; body: string; points: string[] };

export function Walkthrough({ steps }: { steps: Step[] }) {
  const [active, setActive] = useState<ScreenId>(steps[0].id);
  const refs = useRef<(HTMLElement | null)[]>([]);

  useEffect(() => {
    const io = new IntersectionObserver((entries) => {
      const visible = entries.filter((e) => e.isIntersecting).sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0];
      if (visible) setActive((visible.target as HTMLElement).dataset.step as ScreenId);
    }, { rootMargin: '-40% 0px -40% 0px', threshold: [0, 0.25, 0.5, 1] });
    refs.current.forEach((el) => el && io.observe(el));
    return () => io.disconnect();
  }, []);

  return (
    <div className="walk">
      <div className="walk-steps">
        {steps.map((step, i) => {
          const Screen = screens[step.id];
          return (
            <article key={step.id} ref={(el) => { refs.current[i] = el; }} data-step={step.id} className={`walk-step ${active === step.id ? 'is-active' : ''}`}>
              <div className="walk-card">
                <span className="pill pill-signal"><span className="num">{step.n}</span>{step.tag}</span>
                <h3>{step.title}</h3>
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
      <div className="walk-stage">
        <div className="walk-sticky">
          <div className="walk-glow" aria-hidden="true" />
          <div className="walk-frames">
            {steps.map((step) => {
              const Screen = screens[step.id];
              return (
                <div key={step.id} className={`walk-frame ${active === step.id ? 'is-active' : ''}`} aria-hidden={active !== step.id}>
                  <AppFrame active={step.id} label={`${step.title} (fictional case data)`}><Screen /></AppFrame>
                </div>
              );
            })}
          </div>
          <ol className="walk-progress" aria-hidden="true">
            {steps.map((step) => <li key={step.id} className={active === step.id ? 'is-active' : ''} />)}
          </ol>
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

import type { ReactNode } from 'react';
import { TheatreLight } from './Light';
import { delay } from './ui';

export function PageHero({ eyebrow, title, lede, children }: {
  eyebrow?: ReactNode;
  title: ReactNode;
  lede?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <section className="page-hero">
      <TheatreLight variant="page" />
      <div className="wrap page-hero-inner">
        {eyebrow && <p className="eyebrow rise">{eyebrow}</p>}
        <h1 className="h1 rise" style={delay(60)}>{title}</h1>
        {lede && <p className="lead page-hero-lede rise" style={delay(120)}>{lede}</p>}
        {children && <div className="page-hero-extra rise" style={delay(180)}>{children}</div>}
      </div>
    </section>
  );
}

/** A text + visual row used on the deep pages. */
export function Feature({ id, eyebrow, title, body, points, visual, flip }: {
  id?: string;
  eyebrow: ReactNode;
  title: ReactNode;
  body: ReactNode;
  points?: ReactNode[];
  visual: ReactNode;
  flip?: boolean;
}) {
  return (
    <section id={id} className={`feature-row ${flip ? 'is-flipped' : ''}`}>
      <div className="feature-copy" data-reveal>
        <p className="eyebrow">{eyebrow}</p>
        <h2 className="h2">{title}</h2>
        <div className="body">{body}</div>
        {points && (
          <ul className="feature-points">
            {points.map((point, i) => <li key={i}>{point}</li>)}
          </ul>
        )}
      </div>
      <div className="feature-visual" data-reveal style={delay(100)}>{visual}</div>
    </section>
  );
}

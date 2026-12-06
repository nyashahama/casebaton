// A single-series bar chart: one hue (the signal), thin marks with
// rounded data-ends on the baseline, a hover tooltip per bar, selective
// direct labels and a table view for screen readers.
import { useId, useState } from 'react';

export type Bar = { label: string; value: number; note?: string; muted?: boolean };

export function Bars({ title, unit, data, max, highlightLast = true }: { title: string; unit: string; data: Bar[]; max?: number; highlightLast?: boolean }) {
  const top = max ?? Math.max(...data.map((d) => d.value)) * 1.15;
  const [hover, setHover] = useState<number | null>(null);
  const id = useId();
  const ticks = [0, Math.round(top / 2), Math.round(top)];
  return (
    <figure className="bars" aria-labelledby={id}>
      <figcaption id={id} className="bars-title">{title}</figcaption>
      <div className="bars-plot" aria-hidden="true">
        <div className="bars-grid">{ticks.slice().reverse().map((t) => <span key={t}><em className="num">{t}</em></span>)}</div>
        <div className="bars-cols">
          {data.map((d, i) => {
            const last = highlightLast && i === data.length - 1;
            return (
              <div key={d.label} className="bars-col" onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
                <div className="bars-track">
                  {(last || hover === i) && <span className="bars-val num" style={{ bottom: `${(d.value / top) * 100}%` }}>{d.value}</span>}
                  <span className={`bars-bar ${d.muted ? 'is-muted' : ''} ${last ? 'is-last' : ''}`} style={{ height: `${(d.value / top) * 100}%` }} />
                </div>
                <span className="bars-x">{d.label}</span>
                {hover === i && (
                  <span className="bars-tip" role="tooltip">
                    <strong>{d.label}</strong>
                    <span className="num">{d.value} {unit}</span>
                    {d.note && <small>{d.note}</small>}
                  </span>
                )}
              </div>
            );
          })}
        </div>
      </div>
      <table className="sr-only">
        <caption>{title}</caption>
        <thead><tr><th>Period</th><th>{unit}</th></tr></thead>
        <tbody>{data.map((d) => <tr key={d.label}><td>{d.label}</td><td>{d.value}</td></tr>)}</tbody>
      </table>
    </figure>
  );
}

import { useId, useState } from 'react';

export type Bar = { label: string; value: number; note?: string; muted?: boolean };

// The same series feeds both views. Keep every value readable without hover,
// and keep the week-by-week context available to screen readers in either view.
export function Bars({ title, unit, data, max, summary }: {
  title: string; unit: string; data: Bar[]; max?: number; summary?: string;
}) {
  const highest = Math.max(0, ...data.map(d => d.value));
  const top = Math.max(1, highest, max ?? Math.ceil(highest * 1.15));
  const [showData, setShowData] = useState(false);
  const id = useId();
  const hasNotes = data.some(d => d.note);
  const latest = data.at(-1);
  return (
    <figure className="bars" aria-labelledby={id}>
      <figcaption className="bars-title">
        <span id={id}>{title}</span>
        <button type="button" onClick={() => setShowData(!showData)}>{showData ? 'View chart' : 'View data'}</button>
      </figcaption>
      {latest && <div className="bars-summary">
        <strong>{summary ?? latest.value}</strong>
        <span>Week of {latest.label}{latest.note && <> · {latest.note}</>}</span>
      </div>}
      {!showData && <div className="bars-plot" aria-hidden="true">
        <div className="bars-grid">{[top, top / 2, 0].map(t => <span key={t}><em>{t}</em></span>)}</div>
        <div className="bars-cols">
          {data.map((d, i) => {
            const last = i === data.length - 1;
            const height = `${d.value / top * 100}%`;
            return (
              <div key={d.label} className="bars-col">
                <div className="bars-track">
                  <span className="bars-val" style={{ bottom: height }}>{d.value}</span>
                  <span className={`bars-bar ${d.muted ? 'is-muted' : ''} ${last ? 'is-last' : ''}`} style={{ height }} />
                </div>
                <span className="bars-x">{d.label}</span>
              </div>
            );
          })}
        </div>
      </div>}
      <div className={showData ? undefined : 'sr-only'}>
        <table className="bars-table" aria-labelledby={id}>
          <thead><tr><th scope="col">Week</th><th scope="col">{unit}</th>{hasNotes && <th scope="col">Details</th>}</tr></thead>
          <tbody>{data.map(d => <tr key={d.label}>
            <th scope="row">{d.label}</th><td>{d.value}</td>{hasNotes && <td>{d.note ?? '—'}</td>}
          </tr>)}</tbody>
        </table>
      </div>
    </figure>
  );
}

import { h } from 'preact';
import { useRef, useState, useEffect, useLayoutEffect } from 'preact/hooks';
import { I, useQuery } from './ui.jsx';

// Two short cuts, then a still frame. Only the visible role owns a clock.
const CUT = 2380;
const END = 5000;

export function Reel({ active, label, children }) {
  const reduce = useQuery('(prefers-reduced-motion: reduce)');
  const initial = active && !reduce ? 0 : END;
  const frame = useRef(null),
    ring = useRef(null),
    elapsed = useRef(initial);
  const [beat, setBeat] = useState(initial ? 2 : 0);
  const [paused, setPaused] = useState(false),
    [visible, show] = useState(false);
  const ended = beat === 2;
  const running = active && visible && !paused && !ended;
  useLayoutEffect(() => {
    if (reduce) {
      elapsed.current = END;
      setBeat(2);
      setPaused(false);
    }
  }, [reduce]);
  useEffect(() => {
    if (!active) return;
    const el = frame.current;
    const observer = new IntersectionObserver(([event]) => show(event.intersectionRatio >= 0.5), {
      threshold: [0, 0.5],
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [active]);
  useLayoutEffect(() => {
    if (!running) return;
    let last, request;
    function tick(now) {
      if (document.hidden || document.querySelector('dialog[open]')) {
        last = undefined;
      } else {
        if (last !== undefined) elapsed.current = Math.min(END, elapsed.current + Math.min(200, now - last));
        last = now;
        if (!reduce)
          ring.current.setAttribute('stroke-dashoffset', String(100 - (100 * elapsed.current) / END));
        if (elapsed.current === END) {
          setBeat(2);
          return;
        }
        if (elapsed.current >= CUT && beat === 0) setBeat(1);
      }
      request = requestAnimationFrame(tick);
    }
    request = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(request);
  }, [running, beat, reduce]);
  const toggle = () => {
    if (ended) {
      elapsed.current = 0;
      setBeat(0);
      setPaused(false);
    } else setPaused((v) => !v);
  };
  const title = (ended ? 'Replay' : paused ? 'Resume' : 'Pause') + ' ' + label.toLowerCase() + ' example';
  return (
    <div class="reel" ref={frame} data-beat={beat}>
      {children(beat)}
      {active && (
        <button type="button" class="reel-control" onClick={toggle} aria-label={title} title={title}>
          {!ended && (
            <svg aria-hidden="true" viewBox="0 0 36 36">
              <circle
                ref={ring}
                class="reel-clock"
                cx="18"
                cy="18"
                r="16.5"
                pathLength="100"
                stroke-dasharray="100"
                stroke-dashoffset="100"
                fill="none"
                stroke="currentColor"
                stroke-width="1.8"
              />
            </svg>
          )}
          <I name={ended ? 'RotateCcw' : paused ? 'Play' : 'Pause'} size={16} stroke={2.2} />
        </button>
      )}
    </div>
  );
}

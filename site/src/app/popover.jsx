// A small panel anchored to the control that opened it (a calendar entry,
// a check, the team list). Floating UI keeps it on screen as space runs out.
import { h } from 'preact';
import { useLayoutEffect, useRef } from 'preact/hooks';
import { autoUpdate, computePosition, shift, flip, offset } from '@floating-ui/dom';
import { Tool } from './ui.jsx';

export function Popover({ anchor, close, children, title }) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    const box = ref.current;
    let live = true;
    const clean = autoUpdate(anchor, box, () => {
      computePosition(anchor, box, {
        placement: 'right-start',
        strategy: 'fixed',
        middleware: [
          offset(7),
          flip({ fallbackPlacements: ['left-start', 'bottom', 'top'] }),
          shift({ padding: 12, crossAxis: true }),
        ],
      }).then(({ x, y }) => {
        if (live) Object.assign(box.style, { left: x + 'px', top: y + 'px', visibility: 'visible' });
      });
    });
    const out = (e) => {
      if (!box.contains(e.target) && !anchor.contains(e.target)) close();
    };
    const escape = (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        e.preventDefault();
        close();
        anchor.focus({ preventScroll: true });
      }
      if (e.key === 'Tab' && box.querySelectorAll('button,a').length === 1) {
        e.preventDefault();
        close();
        anchor.focus({ preventScroll: true });
      }
    };
    const tick = requestAnimationFrame(() => box.querySelector('button')?.focus({ preventScroll: true }));
    document.addEventListener('pointerdown', out, true);
    document.addEventListener('keydown', escape, true);
    return () => {
      live = false;
      clean();
      cancelAnimationFrame(tick);
      document.removeEventListener('pointerdown', out, true);
      document.removeEventListener('keydown', escape, true);
    };
  }, [anchor]);
  return (
    <div class="popover" ref={ref} role="dialog" aria-label={title}>
      <div class="pop-title">
        <h3>{title}</h3>
        <Tool
          label="Close details"
          icon="X"
          onClick={() => {
            close();
            anchor.focus({ preventScroll: true });
          }}
        />
      </div>
      {children}
    </div>
  );
}

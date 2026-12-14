import { h } from 'preact';
import { useLayoutEffect, useEffect, useState, useRef } from 'preact/hooks';
import { autoUpdate, computePosition, shift, flip, offset } from '@floating-ui/dom';
import { animate } from 'motion/mini';
import {
  ArrowUpRight,
  ArrowRight,
  ArrowLeft,
  ArrowDown,
  Check,
  CheckCheck,
  ChevronDown,
  ChevronRight,
  ChevronLeft,
  ChevronUp,
  CalendarDays,
  CalendarCheck2,
  CalendarClock,
  CalendarPlus,
  CalendarMinus,
  CalendarRange,
  Phone,
  PhoneOutgoing,
  PhoneMissed,
  CircleCheck,
  CirclePlus,
  CircleMinus,
  CirclePlay,
  CirclePause,
  Clock3,
  RotateCcw,
  RefreshCw,
  Link2,
  Maximize2,
  Minimize2,
  X,
  Menu,
  Users,
  ClipboardCheck,
  ClipboardList,
  Hospital,
  Building2,
  ShieldCheck,
  LockKeyhole,
  FileText,
  Eye,
  PackageCheck,
  Stethoscope,
  ReceiptText,
  ChartColumn,
  Calculator,
  Download,
  Monitor,
  Smartphone,
  ArrowRightLeft,
  Pause,
  Play,
  History,
  PanelTop,
  BookOpenText,
  Video,
  LayoutList,
} from 'lucide';
import data from './example.mjs';
const icons = {
  ArrowUpRight,
  ArrowRight,
  ArrowLeft,
  ArrowDown,
  Check,
  CheckCheck,
  ChevronDown,
  ChevronRight,
  ChevronLeft,
  ChevronUp,
  CalendarDays,
  CalendarCheck2,
  CalendarClock,
  CalendarPlus,
  CalendarMinus,
  CalendarRange,
  Phone,
  PhoneOutgoing,
  PhoneMissed,
  CircleCheck,
  CirclePlus,
  CircleMinus,
  CirclePlay,
  CirclePause,
  Clock3,
  RotateCcw,
  RefreshCw,
  Link2,
  Maximize2,
  Minimize2,
  X,
  Menu,
  Users,
  ClipboardCheck,
  ClipboardList,
  Hospital,
  Building2,
  ShieldCheck,
  LockKeyhole,
  FileText,
  Eye,
  PackageCheck,
  Stethoscope,
  ReceiptText,
  ChartColumn,
  Calculator,
  Download,
  Monitor,
  Smartphone,
  ArrowRightLeft,
  Pause,
  Play,
  History,
  PanelTop,
  BookOpenText,
  Video,
  LayoutList,
};
export const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
export function I({ name, size = 18, stroke = 1.85, cls = '' }) {
  return (
    <svg
      class={'ico ' + cls}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth={stroke}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {icons[name].map(([tag, props]) => h(tag, props))}
    </svg>
  );
}
export function Mark({ size = 32, reversed = false }) {
  return (
    <svg width={size} height={size} viewBox="-4 -4 108 108" aria-hidden="true">
      <g transform="rotate(-30 50 50)">
        <path
          d="M66 19H42Q10 19 10 51M34 81H58Q90 81 90 49"
          stroke={reversed ? '#faf9f4' : '#09362e'}
          strokeWidth="20"
          strokeLinecap="round"
          fill="none"
        />
        <rect x="29" y="40" width="42" height="20" rx="10" fill="#ff5b28" />
      </g>
    </svg>
  );
}
export function Brand({ reversed = false }) {
  return (
    <a class="brand" href="#/" aria-label="CaseBaton home">
      <img width="180" height="29" src={reversed ? MEDIA.paper : MEDIA.ink} alt="CaseBaton" />
    </a>
  );
}
export const ids = ['thandi', 'lerato', 'sipho', 'botha', 'pillay', 'naidoo', 'anele', 'marike', 'kabelo'];
export function Face({ id, size = 32 }) {
  const n = ids.indexOf(id);
  return (
    <span
      aria-hidden="true"
      class={'face' + (n < 0 ? ' initials' : '')}
      style={{
        width: size,
        height: size,
        backgroundPosition: (n % 3) * 50 + '% ' + Math.floor(n / 3) * 50 + '%',
      }}
    >
      {n < 0 ? data.persons[id]?.initials : null}
    </span>
  );
}
export function Stack({ ids: who = ids.slice(0, 3), size = 34 }) {
  return (
    <span class="stack">
      {who.map((id) => (
        <Face key={id} id={id} size={size} />
      ))}
    </span>
  );
}
export const external = { target: '_blank', rel: 'noopener noreferrer' };
export const demo = (role) => 'https://demo.casebaton.com/' + (role || '');
export const screenDemo = (name) => 'https://demo.casebaton.com' + MEDIA.paths[name];
export const contact = (topic = 'walkthrough') => 'https://casebaton.com/contact/?topic=' + topic;
export function Link({ href, children, cls = 'go', icon, blank, ...props }) {
  const away = blank ?? href.startsWith('https://');
  return (
    <a class={cls} href={href} {...(away ? external : {})} {...props}>
      {children}
      {icon !== false && <I name={icon || (away ? 'ArrowUpRight' : 'ArrowRight')} size={18} stroke={2} />}
    </a>
  );
}
export function Button({ children, cls = 'go', icon, lead = false, ...props }) {
  const symbol = icon && <I name={icon} size={lead ? 19 : 17} />;
  return (
    <button type="button" class={cls} {...props}>
      {lead && symbol}
      {children}
      {!lead && symbol}
    </button>
  );
}
export function Tool({ label, icon, size = 17, ...props }) {
  return (
    <button class="tool" type="button" aria-label={label} title={label} {...props}>
      <I name={icon} size={size} />
    </button>
  );
}
export function useMotion(ref, key, selector) {
  useLayoutEffect(() => {
    if (reduced() || !ref.current) return;
    const el = selector ? Array.from(ref.current.querySelectorAll(selector)) : [ref.current];
    const a = el.map((node, i) =>
      animate(
        node,
        { opacity: [0, 1], transform: ['translateY(8px)', 'translateY(0px)'] },
        { ease: [0.19, 0.76, 0.37, 1], duration: 0.32, delay: i * 0.043 },
      ),
    );
    return () => a.forEach((m) => m.stop());
  }, [key]);
}
export function useQuery(query) {
  const [matches, set] = useState(() => matchMedia(query).matches);
  useEffect(() => {
    const m = matchMedia(query),
      resize = () => set(m.matches);
    resize();
    m.addEventListener('change', resize);
    return () => m.removeEventListener('change', resize);
  }, [query]);
  return matches;
}
export function Dialog({ title, close, children, cls = '', top = true }) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    const dialog = ref.current,
      prev = document.activeElement;
    dialog.showModal();
    const root = document.documentElement,
      old = root.style.overflow;
    root.style.overflow = 'hidden';
    return () => {
      dialog.close();
      root.style.overflow = old;
      if (prev?.isConnected) prev.focus({ preventScroll: true });
    };
  }, []);
  return (
    <dialog
      ref={ref}
      class={'dialog ' + cls}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      <div class="dialog-in">
        {top && (
          <div class="dialog-top">
            <h2>{title}</h2>
            <Tool label="Close" icon="X" size={20} onClick={close} />
          </div>
        )}
        {children}
      </div>
    </dialog>
  );
}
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

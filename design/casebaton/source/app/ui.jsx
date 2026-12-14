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
export function Glyphs() {
  return (
    <svg width="0" height="0" class="glyphs" aria-hidden="true">
      <defs>
        <linearGradient id="ribbon" x1=".2" y1="0" x2=".95" y2="1">
          <stop stop-color="#447eff" />
          <stop offset=".52" stop-color="#154ffe" />
          <stop offset="1" stop-color="#0737c0" />
        </linearGradient>
        <linearGradient id="rear" x1="0" y1="1" x2=".95" y2="0">
          <stop stop-color="#0269E0" />
          <stop offset=".32" stop-color="#159EFC" />
          <stop offset=".88" stop-color="#53E2D2" />
        </linearGradient>
      </defs>
    </svg>
  );
}
export function Mark({ size = 32 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 36 36" aria-hidden="true">
      <path
        fill="url(#rear)"
        d="M4.1 12.3A11.2 11.2 0 0 1 15.1 2h15a3 3 0 0 1 2.9 3.7l-1.4 5.5H18.4c-2.7 0-4.6 1.2-5.4 4.4L10.1 27.4H2.9A2.8 2.8 0 0 1 .2 24Z"
      />
      <path
        fill="url(#ribbon)"
        d="M7 19.9a10.3 10.3 0 0 1 10.2-8.6H33.3a2.6 2.6 0 0 1 2.5 3.4l-3.3 13.1A9.9 9.9 0 0 1 22.7 35H7.6a3 3 0 0 1-2.9-3.8l1.3-5.3h13.1c2.9 0 5-1.8 5.5-4.5l.4-1.5Z"
      />
    </svg>
  );
}
export function Brand() {
  return (
    <a class="brand" href="#/" aria-label="CaseBaton home">
      <Mark />
      CaseBaton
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

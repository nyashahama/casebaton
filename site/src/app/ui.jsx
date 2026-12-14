import MEDIA from './media.js';
import { h } from 'preact';
import { useLayoutEffect, useEffect, useState, useRef } from 'preact/hooks';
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
export const reduced = () =>
  typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
// Swap the address for a view inside the same page, so it can be shared
// or reloaded, without adding a history entry for every tab.
export const setView = (url) => history.replaceState(null, '', url);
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
      stroke-width={stroke}
      stroke-linecap="round"
      stroke-linejoin="round"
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
          stroke-width="20"
          stroke-linecap="round"
          fill="none"
        />
        <rect x="29" y="40" width="42" height="20" rx="10" fill="#ff5b28" />
      </g>
    </svg>
  );
}
export function Brand({ reversed = false }) {
  return (
    <a class="brand" href="/" aria-label="CaseBaton home">
      <img width="180" height="29" src={reversed ? MEDIA.paper : MEDIA.ink} alt="CaseBaton" />
    </a>
  );
}
// Initials for the people without a portrait in /media/staff.webp.
const initials = { joseph: 'JT', nomsa: 'NZ', priya: 'PS' };
export const ids = ['thandi', 'lerato', 'sipho', 'botha', 'pillay', 'naidoo', 'anele', 'marike', 'kabelo'];
export function Face({ id, size = 32 }) {
  const n = ids.indexOf(id),
    // Preact 11 sets numbers as written, so plain numbers get pixels.
    length = typeof size === 'number' ? size + 'px' : size;
  return (
    <span
      aria-hidden="true"
      class={'face' + (n < 0 ? ' initials' : '')}
      style={{
        width: length,
        height: length,
        backgroundPosition: (n % 3) * 50 + '% ' + Math.floor(n / 3) * 50 + '%',
      }}
    >
      {n < 0 ? initials[id] : null}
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
      node.animate(
        { opacity: [0, 1], transform: ['translateY(8px)', 'translateY(0px)'] },
        { easing: 'cubic-bezier(0.19, 0.76, 0.37, 1)', duration: 320, delay: i * 43, fill: 'backwards' },
      ),
    );
    return () => a.forEach((m) => m.cancel());
  }, [key]);
}
// Pages are prerendered at desktop width, so the first render always
// answers false and the layout effect corrects it before the first paint.
// That keeps hydration exact on every screen.
export function useQuery(query) {
  const [matches, set] = useState(false);
  useLayoutEffect(() => {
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

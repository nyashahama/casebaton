// The site's icon set, plus the few controls a working app needs,
// drawn on the same 16 grid with the same 1.5 stroke.
import { Icon as SiteIcon, type IconName as SiteName } from '@site/components/Icon';

const extra = {
  sun: 'M11 8a3 3 0 1 1-6 0 3 3 0 0 1 6 0ZM8 1v1.5M8 13.5V15M1 8h1.5M13.5 8H15M3 3l1.1 1.1M11.9 11.9 13 13M3 13l1.1-1.1M11.9 4.1 13 3',
  moon: 'M14.25 9.5A6.4 6.4 0 0 1 6.5 1.75 6.35 6.35 0 1 0 14.25 9.5Z',
  menu: 'M2 3.5h12M2 8h12M2 12.5h12',
  plus: 'M8 3v10M3 8h10',
  x: 'M4 4l8 8M12 4l-8 8',
  upload: 'M8 10.5V2.5M5 5.5l3-3 3 3M2.75 10v2.25a1 1 0 0 0 1 1h8.5a1 1 0 0 0 1-1V10',
  chevron: 'M6 3.5 10.5 8 6 12.5',
  down: 'M3.5 6 8 10.5 12.5 6',
  back: 'M10 3.5 5.5 8l4.5 4.5',
  logout: 'M6.25 13.25H3.5a.75.75 0 0 1-.75-.75v-9a.75.75 0 0 1 .75-.75h2.75M10.5 11l3-3-3-3M13.25 8H6',
  swap: 'M4.5 2.5 2 5l2.5 2.5M2 5h9M11.5 8.5 14 11l-2.5 2.5M14 11H5',
  dot: 'M8 8.01v-.02',
  note: 'M3 2.75h10v7.5l-3 3H3zM10 13.25v-3h3M5.5 6h5M5.5 8.5h3',
} as const;

export type IconName = SiteName | keyof typeof extra;

export function Icon({ name, size = 16, className }: { name: IconName; size?: number; className?: string }) {
  if (name in extra) {
    return (
      <svg className={`icon ${className ?? ''}`} width={size} height={size} viewBox="0 0 16 16" aria-hidden="true" focusable="false">
        <path d={extra[name as keyof typeof extra]} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }
  return <SiteIcon name={name as SiteName} size={size} className={className} />;
}

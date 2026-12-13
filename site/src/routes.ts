// Every page of the site. scripts/pages.ts writes one HTML file per
// route from this table, and vite.config.ts builds each of them.

export type PageId =
  | 'home' | 'product' | 'security' | 'pilot' | 'notes' | 'note'
  | 'contact' | 'privacy' | 'terms' | 'not-found';

export type Route = {
  path: string;          // served path, always with a trailing slash
  file: string;          // HTML file relative to site/
  page: PageId;
  title: string;
  description: string;
  slug?: string;         // field-note slug, for page 'note'
};

export const SITE = 'CaseBaton';

export const notes = [
  {
    slug: 'the-hospital-owns-the-booking',
    title: 'Why the hospital owns the booking',
    description: 'How the booker checks the original place and the new one against the hospital list before staff confirm the date.',
  },
  {
    slug: 'when-the-reply-never-comes-back',
    title: 'When the reply never comes back',
    description: 'What the booker checks and what the clerk can tell a patient when a hospital booking change has no reply.',
  },
  {
    slug: 'a-moved-date-is-not-an-extra-operation',
    title: 'A moved date isn’t an extra operation',
    description: 'Why we count patient benefit, theatre throughput and facility contribution separately, and what each one needs as evidence.',
  },
] as const;

export const routes: Route[] = [
  {
    path: '/', file: 'index.html', page: 'home',
    title: 'CaseBaton | Elective theatre coordination',
    description: 'Coordinate cataract cancellations, check who is ready for an earlier date and follow each hospital booking through to surgery and payment.',
  },
  {
    path: '/product/', file: 'product/index.html', page: 'product',
    title: 'How theatre coordination works | CaseBaton',
    description: 'Follow a short-notice opening from the theatre list to the patient call, hospital record, operating register and finance ledger.',
  },
  {
    path: '/security/', file: 'security/index.html', page: 'security',
    title: 'Security and privacy | CaseBaton',
    description: 'Review staff access, the audit trail and the recovery targets your facility needs to agree before importing live data.',
  },
  {
    path: '/pilot/', file: 'pilot/index.html', page: 'pilot',
    title: 'Pilot programme | CaseBaton',
    description: 'Rehearse a cancellation with fictional records, check your hospital’s list and agree how to measure results before supervised use.',
  },
  {
    path: '/notes/', file: 'notes/index.html', page: 'notes',
    title: 'Field notes | CaseBaton',
    description: 'How theatre teams handle an uncertain booking, verify both dates and measure what happened to released time.',
  },
  ...notes.map((note): Route => ({
    path: `/notes/${note.slug}/`, file: `notes/${note.slug}/index.html`, page: 'note', slug: note.slug,
    title: `${note.title} | CaseBaton`, description: note.description,
  })),
  {
    path: '/contact/', file: 'contact/index.html', page: 'contact',
    title: 'Book a walkthrough | CaseBaton',
    description: 'See the workflow on a fictional theatre list and talk through how your lists, bookings and funding work today.',
  },
  {
    path: '/legal/privacy/', file: 'legal/privacy/index.html', page: 'privacy',
    title: 'Privacy notice | CaseBaton',
    description: 'How this website handles information, and how CaseBaton processes personal information for facilities under POPIA.',
  },
  {
    path: '/legal/terms/', file: 'legal/terms/index.html', page: 'terms',
    title: 'Website terms | CaseBaton',
    description: 'The terms that apply to using the CaseBaton website.',
  },
  {
    path: '/404', file: '404.html', page: 'not-found',
    title: 'Page not found | CaseBaton',
    description: 'This page doesn’t exist.',
  },
];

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
  preload?: string;      // hero image to preload
};

export const SITE = 'CaseBaton';

export const notes = [
  {
    slug: 'the-hospital-owns-the-booking',
    title: 'Why the hospital owns the booking',
    description: 'CaseBaton never becomes a second theatre list. Here is what it does instead, and why that makes short-notice moves safer.',
  },
  {
    slug: 'when-the-reply-never-comes-back',
    title: 'When the reply never comes back',
    description: 'A booking change was submitted and the hospital went quiet. How CaseBaton keeps both places, the patient and the staff safe in the gap.',
  },
  {
    slug: 'a-moved-date-is-not-an-extra-operation',
    title: 'A moved date isn’t an extra operation',
    description: 'Why we count patient benefit, theatre throughput and facility contribution separately, and what each one needs as evidence.',
  },
] as const;

export const routes: Route[] = [
  {
    path: '/', file: 'index.html', page: 'home', preload: '/art/dawn.webp',
    title: 'CaseBaton | Elective theatre coordination',
    description: 'When a theatre slot opens at short notice, CaseBaton shows who is ready to take it, what the hospital has confirmed, and who calls the patient next.',
  },
  {
    path: '/product/', file: 'product/index.html', page: 'product',
    title: 'Product | CaseBaton',
    description: 'The coordinator worklist, readiness evidence, a screened reserve list, one offer at a time and dual-end verification of every booking move.',
  },
  {
    path: '/security/', file: 'security/index.html', page: 'security',
    title: 'Security and privacy | CaseBaton',
    description: 'Facility-scoped access, an append-only audit and rehearsed recovery, designed for POPIA from the first release.',
  },
  {
    path: '/pilot/', file: 'pilot/index.html', page: 'pilot',
    title: 'Pilot programme | CaseBaton',
    description: 'Start with a rehearsal, not a rollout. Every stage of a CaseBaton pilot has exit evidence before the next one begins.',
  },
  {
    path: '/notes/', file: 'notes/index.html', page: 'notes',
    title: 'Field notes | CaseBaton',
    description: 'Notes on the design decisions behind CaseBaton: authority, uncertainty, measurement and the patient call.',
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

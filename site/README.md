# CaseBaton marketing site

A static, multi-page site for CaseBaton. Every route is rendered at build
time and hydrated in the browser with Preact, and each page loads only its
own code. The pages are the production build of the identity study in
[`design/casebaton/`](../design/casebaton/START.md): the same calendar,
team examples, workspace tour, pilot, access and contact pages, prerendered
and inside the site's JavaScript budgets.

```sh
npm ci
npm run dev       # http://localhost:5173
npm run build     # type-check, build, prerender into dist/, then run the checks
npm test          # browser tests against dist/ (needs Google Chrome)
SITE_URL=https://example.co.za npm run build   # absolute canonical, sharing and sitemap URLs
npm run preview
```

## Pages

`src/routes.ts` lists every page with its title and description:
Home, Theatre workspace, nine team pages (`/teams/<role>/`), Hospital
pilot, Security and privacy, Field notes (index and three notes), Book a
walkthrough, Privacy, Terms and a 404.

`scripts/pages.ts` writes an HTML shell per route (generated, so
git-ignored), copies the current `../docs/handbook.html` into `public/`, and
writes `public/notices.txt` from the licences of the packages and fonts the
site ships. After the client build, `scripts/prerender.ts` fills each shell
with its rendered page.

| File | Responsibility |
| --- | --- |
| `src/main.jsx`, `src/entry-server.jsx`, `src/pages.jsx` | Browser entry, prerender entry, and which module each page loads |
| `src/app/layout.jsx`, `src/app/shell.jsx` | Skip link, navigation, closing invitation, footer; the tour film loads on demand |
| `src/app/home.jsx`, `desk.jsx`, `calendar.jsx`, `flow.mjs` | The home page, the interactive theatre list and the decisions it allows |
| `src/app/team.jsx`, `reel.jsx`, `role-scenes.jsx`, `departments.js` | Nine desks, each with three scenes and a replay |
| `src/app/product.jsx`, `captures.jsx`, `handoff.jsx` | Workspace captures, booking history and the register |
| `src/app/pilot.jsx`, `security.jsx`, `notes.jsx`, `legal.jsx` | Pilot, access, field notes and the legal text |
| `src/app/contact.jsx`, `enquiry.jsx` | Agendas, the handout and the walkthrough request form |
| `src/app/ui.jsx`, `popover.jsx`, `media.js` | Shared controls, icons, portraits, anchored details and every media path |
| `src/app/example.mjs` | The fictional Friday: people, mornings, candidates, checks and register rows |
| `src/styles/` | Numbered stylesheets in cascade order (`index.css` imports them) |

Views inside a page have their own address, so they can be shared:
`/product/?view=finance`, `/product/?view=hold`, `/pilot/?view=time`,
`/contact/?topic=security`. A page is prerendered in its first view and
applies the requested one before the first paint. Components that change
layout by screen size (`useQuery` in `ui.jsx`) render the desktop layout
first for the same reason, so hydration always matches the HTML.

## Checks

`scripts/check.ts` runs at the end of every build and fails it when:

- the offer or move states in `src/content/states.ts` differ from the
  CHECK constraints in `db/migrations`;
- a page loads more JavaScript than its budget (gzip): the home page 60 KB
  for the theatre calendar, pages built around a working example 40 KB,
  the legal pages and the 404 20 KB;
- a page's `<h1>` is missing from the prerendered HTML or waits for
  JavaScript to appear;
- the copy says "preview", or the home page never says "cataract".

`npm test` (`test/site.test.mjs`) serves `dist/` and drives Chrome, with
every request that leaves the local server blocked. It checks that every
page hydrates without errors, broken images or sideways scrolling at 1440
and 390 px; that a visitor can decline, accept, hold and verify the Monday
move; that deep links open their view; that the enquiry form explains what
is missing; and that the tour film loads with captions.

## Design

The CaseBaton identity is a handoff: two open curves pass one orange
baton. See [`design/casebaton/identity/README.md`](../design/casebaton/identity/README.md)
and the [palette](../design/casebaton/source/identity/palette.json).

- **Colour.** Ink `#09362E` for text and the symbol, Paper `#FAF9F4` as the
  ground, Sage `#E4EDE5` behind the theatre list, Action `#0B5C4A` for
  interactive labels. Baton orange `#FF5B28` is a pointer: it marks the
  current task or step and always sits beside written words. Every booking
  state has a text label; colour never carries it alone.
- **Type.** Newsreader asks the public question in headlines and chapter
  titles; Inter carries every case reference, time, owner and status, with
  tabular figures. Both are the official releases, trimmed by
  `tools/fonts.py` and self-hosted from `public/fonts/` under the SIL Open
  Font License.
- **Pictures.** Fine-line illustrations with one orange detail
  (`public/media/*.webp`): the pass, the ledger, the receiver, the lens, the
  empty theatre and the handout. Their prompts and sources are in
  `design/casebaton/assets/`. Staff portraits are generated pictures of
  fictional people.
- **Product screens.** The React demo at the routes in `src/app/media.js`
  supplies the desktop (1440 × 900) and phone (390 × 738) captures. They use
  a fresh fictional shift, saved as WebP in `public/media/screens/`.
- **Calendar.** The three mornings are a CSS grid in quarter-hour rows
  (`TheatreWeek` in `src/app/calendar.jsx`) rather than a calendar library,
  which keeps the home page within its budget.

## Content rules

The site claims no customers, logos, testimonials or certifications.
Performance figures are targets agreed with each site. All people, cases
and records are fictional, and patients appear only as a case reference and
initials. Copy follows the documents in `../docs/design/`, especially the
booking protocol's patient wording.

## Contact form

Two build-time settings, both in `src/contact.ts`:

- `VITE_FORM_ENDPOINT` receives requests as JSON.
- `VITE_CONTACT_EMAIL` is shown on the contact page. Without an endpoint,
  the form opens a pre-filled email to this address instead.

With neither set, the form says it can't send requests yet, and the build
prints a warning. Set at least one before the site goes live.

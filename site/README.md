# CaseBaton marketing site

A static, multi-page marketing site for CaseBaton. Every route is
server-rendered at build time and hydrated in the browser. Components
are written against React's API and ship as Preact (aliased in
`vite.config.ts`), and each page loads only its own code.

```sh
npm ci
npm run dev       # http://localhost:5173
npm run build     # type-check, build, prerender into dist/, then run the checks
SITE_URL=https://example.co.za npm run build   # absolute canonical, sharing and sitemap URLs
npm run preview
```

## Pages

`src/routes.ts` lists every page with its title and description.
`scripts/pages.ts` writes an HTML shell per route (these are generated,
so they're git-ignored), and `scripts/prerender.ts` fills each built
shell with its server-rendered markup.

Home, Product, Security, Pilot, Field notes (index and three notes),
Contact, Privacy, Terms and a 404.

`scripts/pages.ts` also copies the current `../docs/handbook.html` (rendered
from `docs/` and checked by `make test`) into `public/`.

## Checks

`scripts/check.ts` runs at the end of every build and fails it when:

- the offer or move states in `src/content/states.ts` differ from the
  CHECK constraints in `db/migrations`;
- a page loads more JavaScript than its budget (gzip: home 60 KB,
  other pages 20 KB);
- a page's `<h1>` is missing from the prerendered HTML or waits for
  JavaScript to appear;
- the copy says "preview", or the home page never says "cataract".

## Design

A dark `#070707` ground, surfaces in white at 6%, one surgical-teal
signal colour, pill buttons, 12px cards and two-tone headings. The home
hero is an operating theatre: one overhead lamp lighting the product
screen, drawn in SVG and CSS. See the notes at the top of
`src/styles/base.css`.

- **Type.** Inter (variable, with the optical-size axis) for everything
  set in text; large sizes get Inter Display letterforms automatically.
  Intel One Mono for figures and times. Both are the official releases,
  trimmed by `tools/fonts.py` to the characters the site sets with every
  OpenType feature kept, and self-hosted from `public/fonts/` under the
  SIL Open Font License.
- **Light.** The site has no photographs or paintings. One surgical
  lamp (`public/lamp.svg`) and CSS beams (`TheatreLight` in
  `src/components/Light.tsx`) light the hero, inner pages, note cards
  and closing section; the walkthrough and the statement section use
  the same rail of lamps, lit and unlit. `public/og.jpg` is a capture
  of the lamp over the headline. No stock or third-party imagery.
- **Product screens.** Built in HTML in `src/screens/Screens.tsx`. All
  cases, names and dates are fictional, and patients appear only as a
  case reference and initials.

## Content rules

CaseBaton is at the design and pilot-planning stage, so the site claims
no customers, logos, testimonials or certifications. Performance figures
are labelled as proposed targets from the design baseline. Copy follows
the documents in `../docs/design/`, especially the booking protocol's patient
wording.

## Contact form

Two build-time settings, both in `src/contact.ts`:

- `VITE_FORM_ENDPOINT` receives requests as JSON.
- `VITE_CONTACT_EMAIL` is shown in the footer and on the contact page. Without
  an endpoint, the form opens a pre-filled email to this address instead.

With neither set, the form says it can't send requests yet, and the build
prints a warning. Set at least one before the site goes live.

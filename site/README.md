# CaseBaton marketing site

A static, multi-page marketing site for CaseBaton. Every route is
server-rendered at build time and hydrated in the browser.

```sh
npm ci
npm run dev       # http://localhost:5173
npm run build     # type-check, build, prerender every route into dist/
npm run preview
```

## Pages

`src/routes.ts` lists every page with its title and description.
`scripts/pages.ts` writes an HTML shell per route (these are generated,
so they're git-ignored), and `scripts/prerender.ts` fills each built
shell with its server-rendered markup.

Home, Product, Security, Pilot, Field notes (index and three notes),
Contact, Privacy, Terms and a 404.

## Design

The layout and type system follow the Pulse Framer template: a dark
`#070707` ground, surfaces in white at 6%, one orange signal colour,
pill buttons, 12px cards and two-tone headings. See the notes at the
top of `src/styles/base.css`.

- **Type.** Inter (variable, with the optical-size axis) for everything
  set in text; large sizes get Inter Display letterforms automatically.
  Intel One Mono for figures and times. Both are self-hosted from
  Fontsource under the SIL Open Font License.
- **Artwork.** The skies in `public/art/` are painted procedurally by
  `tools/paint.py` (`python3 -I tools/paint.py`). No stock or
  third-party imagery is used.
- **Product screens.** Built in HTML in `src/screens/Screens.tsx`. All
  cases, names and dates are fictional, and patients appear only as a
  case reference and initials.

## Content rules

CaseBaton is at the design and pilot-planning stage, so the site claims
no customers, logos, testimonials or certifications. Performance figures
are labelled as proposed targets from the design baseline. Copy follows
the documents in `../design/`, especially the booking protocol's patient
wording.

## Contact form

Set `VITE_FORM_ENDPOINT` at build time to receive requests as JSON.
Without it the form validates and confirms locally, and tells the
visitor that nothing was sent.

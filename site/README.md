# CaseBaton marketing site

The site shows a cancellation from theatre release to payment. The [staff application](../README.md#run-the-application) runs separately. All screens and examples here use fictional cases.

## Run locally

From the repository root, use the [pinned Node and npm versions](../DEVELOPMENT.md#tools-for-this-revision).

```sh
npm --prefix site ci
npm --prefix site run dev
npm --prefix site run build
npm --prefix site run preview
```

Use `SITE_URL=https://example.co.za npm --prefix site run build` with the actual origin to generate absolute sharing links, canonical URLs and a sitemap. Local builds omit the sitemap.

## Verify

The build type-checks, renders all 12 routes, compares the offer and move states to PostgreSQL and checks page titles, assets and JavaScript budgets. The compressed limits are 60 KB for the homepage and 20 KB for other pages.

After `make setup` and a default site build, run the browser checks with the existing staff test tools.

```sh
CHROME_BIN=$(command -v google-chrome) node --test site/test/tour.mjs
```

The tests start a local server and check film playback, captions, mobile workspace switching, booking responses and the email draft. They use fictional form inputs.

## Update the site

- [Routes](src/routes.ts) defines titles, descriptions and paths. [Page generation](scripts/pages.ts) writes the HTML shells and copies the generated [handbook](../docs/handbook.html). [Prerendering](scripts/prerender.ts) adds each page’s HTML and copies the [site media](media/) into the build. Vite aliases the React imports to Preact.
- Capture the standalone workspace at 1440 × 900 and 390 × 675 with the initial fictional shift and dark appearance. The [screen selector](src/components/Workspace.tsx) uses the clerk dashboard, theatre lists, booker queue, finance reconciliation and manager reports. Security uses the administrator audit log.
- The [film](media/overview.mp4) and [English captions](media/overview.vtt) show a separate local rehearsal with simulated external events. Keep marketing media in `media/`. The staff workspace also bundles `public/`.
- The theatre illustration was generated for CaseBaton. The sharing image and GitHub banner use the same illustration. Inter and Newsreader are self-hosted under the SIL Open Font License. Shared fonts, the mark and icons also appear in the staff app. Keep marketing-only styles out of the shared base.
- Keep facility targets separate from measured results. Check booking and patient-contact examples against the [staff workflow](../docs/api/moves-and-contact.md).

## Contact

By default, the form opens an email draft addressed to the CaseBaton outreach inbox. The visitor must send it. Set `VITE_CONTACT_EMAIL` at build time to change the address. Set `VITE_FORM_ENDPOINT` to submit JSON to an approved service instead. The form only reports delivery after an HTTP success response. Never put secrets in these public settings.

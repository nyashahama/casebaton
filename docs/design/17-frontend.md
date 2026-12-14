# 17 Browser workspaces, legacy `/staff` and marketing site

CaseBaton ships three TypeScript browser codebases in one repository—two embedded directly
into `bin/casebaton-staff` via `staffweb/embed.go` (`//go:embed dist`) and one standalone
prerendered marketing site (`site/`). *(An untracked legacy `frontend/dist` folder, if
present locally, is unused and superseded by `site/`, `workspace/`, and `staffweb/`.)*

## 1. Role workspaces (`workspace/`, served at `/`)

Built with React `19.3.1`, TypeScript `7.0.2`, Vite `8.4.1`, and a zero-dependency History
API router (`workspace/src/router.tsx` via `useSyncExternalStore`). Compile-time flag
`__LIVE_WORKSPACE__` (`CASEBATON_LIVE=1`) switches between the live API store and the
standalone fictional demo (`make workspace`, port `5180`).

### Navigation tree (`workspace/src/roles.ts`, `App.tsx`)

```text
/
├── /clerk                 ClerkToday · /worklist · /openings[/:id] · /moves[/:id]
│                          /calls · /lists · /lists/import · /lists/intake (live)
│                          /exceptions · /reserve · /reviews (live) · /cases/:id
├── /manager               ManagerToday · /releases · /duty · /reviews · /reports
│                          /register (live) · /worklist · /exceptions (live)
│                          /lists · /moves[/:id] · /cases/:id
├── /booker                BookingQueue · /history · /lists · /moves/:id · /cases/:id
├── /practice              Inbox · /patients · /done · /tasks/:id · /cases/:id
├── /surgeon               Inbox · /lists · /patients · /tasks/:id · /cases/:id
├── /anaesthetist          Inbox · /lists · /tasks/:id · /cases/:id
├── /pharmacy              Requests · /schedule · /tasks/:id (cases/:id → Restricted)
├── /finance               Reconciliation · /slots · /reports (cases/:id → Restricted)
└── /admin                 Members · /audit · /connectors (cases/:id → Restricted)
```

Live navigation items filter by `needs?: string[]` against `api.session.capabilities`;
an unauthorised workspace redirects to the last permitted role or the assigned home, and `pharmacy`, `finance`, and `admin` render `<Restricted />` on direct
`/cases/:id` URLs (backed by server-side access enforcement).

The clerk and manager share `views/Today.tsx`. Their labels are **Today** and **Decisions**.
`data/shift.ts` orders live work by real deadlines and removes openings already on offer or held.
The queue reads only data provided for this role. The clock advances independently of the
last successful check. Separate chunks load administration, register, recovery, finance and
reports when needed. Navigation and sign-out stay available if a chunk fails to load.

### Live session, zero-storage and lost-reply state machine (`workspace/src/data/`)

```mermaid
stateDiagram-v2
  [*] --> CheckingSession: mount / focus / pageshow
  CheckingSession --> Unauthenticated: 401 sign_in_required
  CheckingSession --> ServiceUnavailable: network / 5xx
  CheckingSession --> NoWorkspace: 200 but 0 mapped roles
  CheckingSession --> Ready: 200 + grants mapped to roles
  Unauthenticated --> CheckingSession: rehearsal login or /auth/login
  Ready --> Ready: focus / 30s revalidation
  Ready --> SubmittingCommand: explicit POST (Idempotency-Key + If-Match)
  SubmittingCommand --> Ready: 2xx → refresh scoped data
  SubmittingCommand --> AutoReplayOnce: ordinary command network failure, same key
  SubmittingCommand --> ReadReceipt: one-time instruction reply lost
  ReadReceipt --> VerifyHospitalRecord: receipt or uncertain result
  RecoveryPrompt --> ReadReceipt: check saved result
  AutoReplayOnce --> Ready: 2xx saved receipt
  AutoReplayOnce --> RecoveryPrompt: still unreachable
  SubmittingCommand --> StaleReload: 412 version_changed
  StaleReload --> Ready: explicit reload & recheck
  SubmittingCommand --> SessionEnded: 401 → wipe in-memory state immediately
  Ready --> SessionEnded: logout or revoked grant → scrub DOM
```

- **Zero patient storage (`useLiveStore`, `store.tsx`):** protected records live strictly in
  React memory with `cache: 'no-store'`. `sessionStorage` is untouched in live mode
  (`workspace/test/live.mjs` asserts `sessionStorage.length === 0`); `localStorage` stores
  the last selected role (`casebaton.workspace.${staffId}`) and the light or dark appearance
  (`casebaton.appearance`). Both preferences are optional. Disabling storage leaves the live workspace usable.
- **Demo mode (`useDemoStore`, `seed.ts`):** seeds fictional `Kestrel Park Day Hospital`
  (`Friday 13 March 2026, 14:08`) in `sessionStorage['casebaton-workspace-v1']` with
  one-click reset.
- **API client (`workspace/src/data/http.ts`):** prefixes `/v1/facilities/${facilityId}`,
  attaches `X-CSRF-Token`, `Idempotency-Key` (`crypto.randomUUID()`), optional `If-Match: "<v>"`,
  retries ordinary commands once with the same key on a network `TypeError` and clears
  session state on `401`. Interrupted booking and contact instructions use a read-only receipt
  lookup. They never automatically send a second command. Evidence, upload and handover
  forms keep the original receipt key in memory for an explicit check.
- **Facility wall-clock conversion (`workspace/src/data/zoned.ts`):** `zonedInstant(local, timeZone)`
  converts `<input type="datetime-local">` values to exact UTC RFC 3339 strings using
  two-pass `Intl.DateTimeFormat('en-CA', { timeZone, hourCycle: 'h23' })` convergence (DST-safe,
  tested in `workspace/test/zoned.test.mjs`). `ZonedTime` / `ObservedAt` render local
  wall-clock inputs paired with hidden UTC ISO fields.
- **Minor-unit currency safety (`workspace/src/data/finance.ts`):** parses decimal input
  into exact integer minor units (`minorUnits`) and formats with `BigInt`
  (`formatPostingAmount`), blocking path traversal via strict UUID checks (`isRecordId`).

### Design tokens (`workspace/src/brand/base.css` + `workspace/src/styles/workspace.css`)

| Token | Value | Purpose |
| --- | --- | --- |
| `--bg` / `--bg-raise` | `#101718` / `#162021` | Dark background and raised surfaces |
| `--surface` / `--surface-2` / `--surface-3` | `#213031` / `#29393a` / `#334445` | Cards, rows and controls |
| `--ink` / `--ink-2` / `--ink-3` | `#f5faf9` / `#d3e0de` / `#b4c6c4` | Primary and supporting text |
| `--signal` / `--signal-wash` | `#80e4c8` / `#20443e` | Primary actions and focus |
| `--ok` / `--warn` / `--info` / `--risk` | `#8fe3ab` / `#ffcd82` / `#b3d7ff` / `#ffa89d` | Status paired with text |
| Light appearance | `#f6f9f8` / `#ffffff` / `#112726` | Background, raised surface and primary text |
| `--sans` / `--mono` | `'Inter'` / `'Intel One Mono'` (`tnum`, `cv05`, `cv08`) | Self-hosted WOFF2 fonts; tabular numerals & slashed zero for case refs |
| `--side-w` / `--top-h` | `232px` / `64px` | Sticky sidebar + blurred topbar; drawer collapse at `≤ 1020px` |
| `--r-sm` / `--r` / `--r-lg` / `--r-pill` | `8px` / `12px` / `20px` / `999px` | Consistent component radii |

## 2. Legacy upload and funding app (`staffweb/`, served at `/staff`)

Uses React `19.3.1`, `@tanstack/react-router` `1.171.0`, TypeScript `7.0.2`, Vite `8.4.1`,
and a light editorial stylesheet (`staffweb/src/styles.css`: `#f7f7f4` ground, `#ffffff`
paper, `#242722` ink, Georgia serif headings, breakpoints `730px`/`500px`).

- **Routes (`staffweb/src/main.tsx`):** `/` → redirect `/staff`; `/staff` (`WorklistPage`);
  `/staff/upload?importId=` (`UploadPage` + 1 s `UploadStatus` poller);
  `/staff/cases/$caseId?bookingId=` (`FundingPage` keyed on `[caseId, bookingId]`).
- **Safety & recovery (`auth.tsx`, `api.ts`, `funding.tsx`, `upload.tsx`):**
  - Polls `/v1/session` on mount, `focus`, `pageshow`, `visibilitychange` and every `30 s`
    with generation counter preventing stale replies.
  - Remounts `SessionContext` on any change to `[subject, facilityId, sessionId, csrfToken, canImport, canVerify]`.
  - `recoverFunding()` calls `GET /command-receipt` (`record_case_evidence`) and ONLY falls
    back to `saveFunding()` on `404` (never retries writes on `403`).
- **Build & embedding:** `make build` builds `staffweb` into `staffweb/dist/`, then builds
  live `workspace` (`CASEBATON_LIVE=1`) into `staffweb/dist/workspace/` (`--base /workspace/`);
  `staffweb/embed.go` (`//go:build staffui`) embeds the entire `dist/` tree into `bin/casebaton-staff`.

## 3. Marketing site (`site/`, standalone prerendered MPA)

Written for **Preact 11** directly (JSX compiles to Preact's runtime) and prerendered with
`preact-render-to-string` across 21 routes (`/`, `/product/`, nine `/teams/<role>/`,
`/security/`, `/pilot/`, `/notes/`, 3 field notes, `/contact/`, `/legal/privacy/`,
`/legal/terms/`, `/404`). The pages are the production port of the approved identity study in
`design/casebaton/` (see `site/README.md`).

- Copies `../docs/handbook.html` into `public/handbook.html` during `scripts/pages.ts`.
- **Automated build gate (`site/scripts/check.ts`):**
  1. Verifies `site/src/content/states.ts` (`offerStates`, `moveStates`) matches the exact
     `CHECK (state IN (...))` clauses in `db/migrations/*.sql` (zero schema-to-marketing drift).
  2. Enforces gzipped JS budgets: **≤ 60 KB** on `/` (the theatre calendar), **≤ 40 KB** on
     pages built around a working example, **≤ 20 KB** on the legal pages and `/404`.
  3. Verifies prerendered visible `<h1>` on every page, copy rules (no `"preview"`, home
     mentions `"cataract"`), and required self-hosted fonts (`inter.woff2`, `newsreader.woff2`),
     `handbook.html` and `og.jpg`.
- **Browser tests (`site/test/site.test.mjs`, `npm test` after a build):** every route hydrates
  without console errors or sideways scrolling at 1440 and 390 px, the calendar journey
  (decline, accept, missing reply, three checks, callbacks), deep links and the enquiry form.

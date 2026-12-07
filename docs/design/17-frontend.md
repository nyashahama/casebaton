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
attempting to visit an unauthorised workspace redirects to the user's highest-priority
assigned role, and `pharmacy`, `finance`, and `admin` render `<Restricted />` on direct
`/cases/:id` URLs (backed by server-side access enforcement).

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
  SubmittingCommand --> AutoReplayOnce: network TypeError (same Idempotency-Key)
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
  only the last selected role slug (`casebaton.workspace.${staffId}`).
- **Demo mode (`useDemoStore`, `seed.ts`):** seeds fictional `Kestrel Park Day Hospital`
  (`Friday 13 March 2026, 14:08`) in `sessionStorage['casebaton-workspace-v1']` with
  one-click reset.
- **API client (`workspace/src/data/api.ts`):** prefixes `/v1/facilities/${facilityId}`,
  attaches `X-CSRF-Token`, `Idempotency-Key` (`crypto.randomUUID()`), optional `If-Match: "<v>"`,
  auto-replays a POST **once** with the same `Idempotency-Key` on network `TypeError`,
  maps ~65 backend error codes to plain-English messages, and triggers instant session
  scrub on `401`.
- **Facility wall-clock conversion (`workspace/src/data/zoned.ts`):** `zonedInstant(local, timeZone)`
  converts `<input type="datetime-local">` values to exact UTC RFC 3339 strings using
  two-pass `Intl.DateTimeFormat('en-CA', { timeZone, hourCycle: 'h23' })` convergence (DST-safe,
  tested in `workspace/test/zoned.test.mjs`). `ZonedTime` / `ObservedAt` render local
  wall-clock inputs paired with hidden UTC ISO fields.
- **Minor-unit currency safety (`workspace/src/data/finance.ts`):** parses decimal input
  into exact integer minor units (`minorUnits`) and formats with `BigInt`
  (`formatPostingAmount`), blocking path traversal via strict UUID checks (`isRecordId`).

### Design tokens (`site/src/styles/base.css` + `workspace/src/styles/workspace.css`)

| Token | Value | Purpose |
| --- | --- | --- |
| `--bg` / `--bg-raise` / `body` | `#070707` / `#0d0d0d` / `#0a0a0a` | Low-glare dark theatre workstation ground |
| `--surface` / `--surface-2` / `--surface-3` | `rgb(255 255 255 / 0.06 \| 0.09 \| 0.13)` | Layered cards, rows & interactive controls |
| `--ink` / `--ink-2` / `--ink-3` / `--ink-soft` | `#ffffff` / `0.66` / `0.56` / `#e8e8e8` | High-contrast text hierarchy |
| `--signal` / `--signal-ink` / `--signal-wash` | `#2fc5b3` / `#6fdccd` / `14%` | Surgical teal primary accent & active focus |
| `--ok` / `--warn` / `--info` / `--risk` | `#4ade80` / `#fbbf24` / `#9bbcff` / `#fb7185` | Semantic status (always paired with text + dot/icon) |
| `--sans` / `--mono` | `'Inter'` / `'Intel One Mono'` (`tnum`, `cv05`, `cv08`) | Self-hosted WOFF2 fonts; tabular numerals & slashed zero for case refs |
| `--side-w` / `--top-h` | `248px` / `56px` | Sticky sidebar + blurred topbar; drawer collapse at `≤ 1020px` |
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

Authored in TypeScript against React 19 types, aliased at build time to **Preact 11** +
`preact-render-to-string` for minimal bundles across 12 prerendered routes (`/`, `/product/`,
`/security/`, `/pilot/`, `/notes/`, 3 field notes, `/contact/`, `/legal/privacy/`,
`/legal/terms/`, `/404`).

- Copies `../docs/handbook.html` into `public/handbook.html` during `scripts/pages.ts`.
- **Automated build gate (`site/scripts/check.ts`):**
  1. Verifies `site/src/content/states.ts` (`offerStates`, `moveStates`) matches the exact
     `CHECK (state IN (...))` clauses in `db/migrations/*.sql` (zero schema-to-marketing drift).
  2. Enforces gzipped JS budgets: **≤ 60 KB** on `/`, **≤ 20 KB** on all other pages.
  3. Verifies prerendered visible `<h1>` on every page, copy rules (no `"preview"`, home
     mentions `"cataract"`), and required self-hosted fonts (`inter.woff2`, `intel-one-mono.woff2`),
     `handbook.html` and `og.jpg`.

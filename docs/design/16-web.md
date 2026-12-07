# 16 HTTP layer, middleware and route map (`internal/staff`)

`internal/staff` serves three surfaces on one origin from one `http.ServeMux`
(`cmd/casebaton-staff` listening on `127.0.0.1:8090` behind Caddy):

1. **`/v1/*`** — JSON API (all 77 routes in [openapi.yaml](openapi.yaml) and [../api/README.md](../api/README.md)).
2. **`/auth/login`, `/auth/callback`** — OIDC + PKCE + MFA browser redirect routes (facility mode only; `404` in rehearsal).
3. **`/` and `/staff`** — Embedded static React 19 SPAs (`staffweb.Files()` via `//go:embed dist`): `/staff` and `/staff/*` serve `index.html` (`staffweb/`), all other paths serve `workspace/index.html` (`workspace/`).

## 1. Exact HTTP middleware stack (outermost → innermost)

Verified against `internal/staff/server.go`, `session.go`, and `facility_login.go`:

1. **Global security headers (`(*server).ServeHTTP`, `server.go:85-89`):** set on **every**
   HTTP response (HTML, assets, JSON, errors):
   - `Cache-Control: no-store`
   - `X-Content-Type-Options: nosniff`
   - `Referrer-Policy: no-referrer`
   - `Content-Security-Policy: default-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'`
2. **Host & HSTS guard (`server.go:90-105`):**
   - Facility mode (`site.Login != nil`): requires `strings.EqualFold(r.Host, site.Login.host)`,
     else `403 {"code":"facility_host_required"}`. Sets `Strict-Transport-Security: max-age=31536000`.
   - Rehearsal mode (`site.Login == nil`): requires `r.Host` host part to be `"localhost"`
     or loopback IP, else `403 {"code":"local_host_required"}`.
3. **Cross-origin request protection (`server.go:81, 106`):** Go stdlib
   `http.NewCrossOriginProtection().Handler(s.mux)` validates `Sec-Fetch-Site` / `Origin`
   before dispatching to `s.mux`.
4. **Route dispatch (`http.ServeMux`):**
   - Static files (`assets/*`, `workspace/assets/*`, or any path with extension) served by
     `http.FileServerFS(assets)` (`GET`/`HEAD` only; other methods → `405` + `Allow: GET, HEAD`).
   - SPA HTML routes in facility mode pass `facilityPageAllowed(w, r)` — verifies active
     `__Host-casebaton_staff` session, else `303 /auth/login` (except `/?signin=<reason|signed_out>`
     which renders the sign-in explanation screen).
   - Unmatched `/v1/` paths return JSON `404 {"code":"not_found"}`.
5. **Cookie pre-check (`s.withStaff`, `server.go:155-159`):** requires session cookie
   (`__Host-casebaton_staff` or `casebaton_staff`) with length `20..100`, else `401
   {"code":"sign_in_required"}` (plus `"signInUrl":"/auth/login"` in facility mode).
6. **POST body ceiling (`server.go:160-162`):** wraps `r.Body` in
   `http.MaxBytesReader(w, r.Body, 10<<20)` (10 MiB); individual handlers enforce tighter
   caps (`4 KiB` login, `16 KiB` standard commands, `64 KiB` evidence, `2 MiB` CSV).
7. **Per-request timeout (`server.go:163-165`):** `context.WithTimeout(r.Context(), 30*time.Second)`.
8. **Facility-bound transaction (`core.BeginFacility`, `server.go:166-171`):** opens
   `sql.LevelReadCommitted` transaction and executes transaction-local
   `set_config('app.facility', $1, true)` and `set_config('search_path', 'casebaton,public', true)`.
9. **Session, CSRF, recovery fence & facility-code check (`s.actor`, `server.go:172-175`, `session.go:101-136`):**
   - Reads current `generation` from `BookingJournal` (`503 recovery_journal_unavailable` on error).
   - Locks `staff_session` row `FOR SHARE` matching `token_digest`, `revoked_at IS NULL`,
     `expires_at > clock_timestamp()`, `recovery_generation`, `issuer`, and active `staff`.
   - On methods other than `GET`/`HEAD`, verifies `X-CSRF-Token` via constant-time digest
     compare (`403 csrf_required`).
   - Computes `actor.EffectsFenced` from `recovery_gate`.
   - Verifies URL `{facility}` equals `actor.FacilityCode` (`404 not_found` on mismatch).
10. **Commit-before-reply & separate-tx denial auditing (`server.go:177-216`):**
    - On handler error: rolls back `tx`. If authenticated actor hit `403` or `404` on a
      facility route (`kind != ""`), commits an `audit_event` (`denied` or `unavailable`) in
      a fresh transaction (`s.auditDenied`). Unwrapped errors log only route + SQLSTATE or
      `%T` and return `500 {"code":"request_failed"}`.
    - On handler success: commits `tx` FIRST, then writes headers (`ETag`, `Set-Cookie`),
      HTTP status (default `200`), `Content-Type: application/json; charset=utf-8`, and JSON
      body (`writeReply`).

*(Note on rate limiting: CaseBaton does not embed an in-process HTTP rate limiter; Caddy
and the hospital's network perimeter/OIDC IdP own network-layer throttling and MFA lockout.)*

## 2. Endpoint signature and `core.RunCommand` pattern

Every workflow route in `internal/staff/routes.go` has the uniform signature:

```go
type Endpoint func(r *http.Request, tx *sql.Tx, a core.Actor) (core.Reply, error)
```

- **Facility-grant commands** call `core.RunCommand` / `core.RunCommandWithGrant` (checks
  `staff_allowed(..., 'facility', facilityID)`, advisory-locks `(facility, staff, op, key)`,
  replays saved `command_receipt` on matching digest, rejects `409 key_reused` on mismatch,
  commits domain write + `command_receipt` + `audit_event` together, returns `201`).
- **Scoped commands** (source or case) verify `core.RequireSource` / `core.HoldCaseAccess`
  first, then call `core.RunAuthorizedCommand` with an `authorizeReplay` callback so even
  replayed receipts re-check live grants.
- **Lost replies** route through `GET /v1/facilities/{facility}/command-receipt`
  (`internal/staff/command_receipt.go`), dispatching all 44 `Command-Operation` values to
  their matching authority-checked receipt readers.

## 3. Complete 77-route dispatch map (`routes.go` + `server.go`)

Exact 1:1 parity with `tools/check_docs.py` and [openapi.yaml](openapi.yaml) (`{F}` =
`/v1/facilities/{facility}`):

| Group | Count | Routes & Go handlers |
| --- | --- | --- |
| **Session & receipts** | 4 | `POST /v1/login` (`s.login`, rehearsal), `GET /v1/session` (`s.session`), `POST /v1/logout` (`s.logout`), `GET {F}/command-receipt` (`commandReceipt`) |
| **Sources & lists** | 8 | `POST {F}/imports` (`sources.ImportList`), `GET {F}/imports/{import}` (`sources.ImportStatus`), `GET {F}/sources` (`sources.SourceDirectory`), `GET {F}/sources/{source}/issues` (`sources.ListSourceIssues`), `POST {F}/sources/{source}/issues/{issue}/actions` (`sources.RecordSourceIssueAction`), `POST {F}/sources/{source}/identity-links/lookup` (`sources.SourceIdentityLink`), `POST {F}/sources/{source}/identity-links/{entity}/replacements` (`sources.ReplaceSourceIdentity`), `POST {F}/sources/{source}/outcome-observations` (`sources.RecordOutcomeObservation`) |
| **Verified intake** | 5 | `GET {F}/sources/{source}/intake-options` (`sources.IntakeOptions`), `POST {F}/sources/{source}/sessions` (`sources.RegisterIntakeSession`), `POST {F}/sources/{source}/cases` (`sources.RegisterIntakeCase`), `POST {F}/sources/{source}/cases/{case}/waiting-observations` (`sources.RecordWaitingObservation`), `POST {F}/sources/{source}/cases/{case}/booking-identities` (`sources.RegisterBookingIdentity`) |
| **Work & evidence** | 7 | `GET {F}/workspace` (`admin.WorkspaceDirectory`), `GET {F}/worklist` (`cases.Worklist`), `GET {F}/tasks` (`cases.ListAssignedTasks`), `GET {F}/tasks/{task}` (`cases.TaskDetail`), `POST {F}/tasks/{task}/actions` (`cases.RecordTaskAction`), `GET {F}/cases/{case}` (`cases.CaseDetail`), `POST {F}/cases/{case}/evidence` (`cases.RecordCaseEvidence`) |
| **Releases, openings & reserve** | 11 | `GET {F}/released-bookings` (`cases.ListReleasedBookings`), `GET/POST {F}/bookings/{booking}/release-follow-up` (`cases.ReleaseFollowUpDetail` / `RecordReleaseFollowUp`), `GET/POST {F}/openings` (`offers.ListOperationalOpenings` / `ApproveOpening`), `GET {F}/openings/{opening}` (`offers.OpeningDetail`), `GET {F}/openings/{opening}/candidates` (`offers.ListOpeningCandidates`), `POST {F}/openings/{opening}/withdrawals` (`offers.WithdrawOpening`), `POST {F}/openings/{opening}/readiness-requests` (`offers.RequestOpeningReadiness`), `GET/POST {F}/cases/{case}/reserve-permissions` (`offers.ReservePermissionDetail` / `RecordReservePermission`) |
| **Offers & priority departures** | 7 | `POST {F}/openings/{opening}/offers` (`offers.CreateOffer`), `GET {F}/offers` (`offers.ListOperationalOffers`), `GET {F}/offers/{offer}` (`offers.OfferDetail`), `POST {F}/offers/{offer}/responses` (`offers.RespondOffer`), `GET {F}/priority-departures` (`offers.ListPriorityDepartures`), `POST {F}/openings/{opening}/priority-departures` (`offers.RequestPriorityDeparture`), `POST {F}/priority-departures/{departure}/decisions` (`offers.DecidePriorityDeparture`) |
| **Moves & patient contact** | 9 | `GET {F}/moves` (`offers.ListOperationalMoves`), `GET {F}/moves/{move}` (`offers.MoveDetail`), `POST {F}/moves/{move}/submit` (`offers.SubmitMove`), `POST {F}/moves/{move}/execution-instructions` (`fx.IssueMoveInstruction`), `POST {F}/moves/{move}/reconciliations` (`offers.ReconcileMove`), `POST {F}/moves/{move}/withdrawals` (`offers.WithdrawPreparedMove`), `GET/POST {F}/moves/{move}/patient-contact` (`offers.PatientContactDetail` / `fx.AuthorisePatientContact`), `POST {F}/moves/{move}/patient-contact/{attempt}/outcomes` (`offers.RecordPatientContact`) |
| **Outcomes, finance & reports** | 11 | `GET/POST {F}/cases/{case}/outcomes` (`outcomes.GetCaseOutcomes` / `PostCaseOutcome`), `GET/POST {F}/moves/{move}/slot-dispositions` (`outcomes.GetSlotDispositions` / `RecordSlotDisposition`), `GET/POST {F}/reports/cohorts` (`outcomes.ListReportCohorts` / `DefineReportCohort`), `GET/POST {F}/reports/sessions` (`outcomes.GetSessionReport` / `PrepareSessionReport`), `GET {F}/finance/queue` (`outcomes.FinanceQueue`), `POST {F}/finance/queries` (`outcomes.RaiseFinanceQuery`), `POST {F}/finance/queries/{query}/answers` (`outcomes.AnswerFinanceQuery`) |
| **Site admin, duty & handover** | 8 | `GET {F}/members` (`admin.ListMembers`), `POST {F}/members/{staff}/actions` (`admin.RecordMemberAction`), `POST {F}/invitations` (`admin.InviteMember`), `POST {F}/invitations/{invitation}/withdrawals` (`admin.WithdrawInvitation`), `GET {F}/audit` (`admin.ReadAuditLog`), `GET/POST {F}/duty` (`admin.DutyRoster` / `AssignDuty`), `POST {F}/handover` (`admin.SaveHandover`) |
| **Recovery & exports** | 7 | `GET {F}/recovery` (`offers.RecoveryDetail`), `POST {F}/recovery/reviews` (`fx.ScanRecovery`), `POST {F}/recovery/reviews/{review}/resolutions` (`offers.ResolveRecovery`), `POST {F}/recovery/releases` (`fx.ReleaseRecovery`), `POST {F}/cases/{case}/exports` (`offers.PrepareCaseExport`), `GET {F}/exports/{export}` (`offers.CaseExportDetail`), `POST {F}/exports/{export}/revocations` (`offers.RevokeCaseExport`) |

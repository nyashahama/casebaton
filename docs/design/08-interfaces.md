# 08 Interfaces

These contracts govern the shipped CaseBaton staff API (`/v1`), file imports, external
identity/mail/journal boundaries, and the qualification bar for a future hospital booking
adapter. Public South African hospital records do not establish that a given hospital
exposes electronic scheduling APIs; every workflow operates cleanly via approved CSV lists
and staff-mediated hospital execution (`R0`–`R1`).

## Site capability profile

| Mode (`site_control.booking_mode`) | Inputs and actions | Minimum evidence for activation |
| --- | --- | --- |
| `readiness_only` (`R0` shadow) | Approved full-session CSV list imports (`imports_enabled = true`) or verified staff intake; readiness, funding, clinical review & outcome reporting | Issued identifiers, source owner/deputy, capture time, OIDC+MFA, lawful POPIA basis & reconciliation owner |
| `staff_mediated` (`R1` supervised) | Adds reserve permissions, staffed openings, expiring offers, PostgreSQL claims, immutable move intents, journal-marked handoffs, dual-end readback & patient contact | Hospital's native move procedure, genuine capacity release, named booker roles, V09 restore & journal drill pass, signed `set_site_controls.sql` |
| `adapter_mediated` (`Later`) | Qualified connector executes conditional hospital move after staff approval | All manual evidence plus atomic conditional write, stable caller operation key, definitive disposition lookup, dropped-reply & outside-edit sandbox tests |

## API conventions (`/v1`)

- **Transport & base path:** JSON (`application/json; charset=utf-8`), `camelCase` field
  names, UTF-8, served over HTTPS on the same origin as the embedded browser apps.
  - Top-level routes: `POST /v1/login` (rehearsal loopback only), `GET /v1/session`,
    `POST /v1/logout`, plus OIDC browser routes `GET /auth/login` and `GET /auth/callback`.
  - Facility-scoped prefix: `/v1/facilities/{facility}` where `{facility}` is the facility
    code returned by `GET /v1/session` (must match the authenticated actor's facility, else
    non-enumerating `404 not_found`).
- **Authentication & CSRF:** session cookie (`__Host-casebaton_staff` in facility mode;
  `casebaton_staff` in rehearsal) on every request; `X-CSRF-Token` (from `GET /v1/session`)
  required on every `POST`, plus Go `http.NewCrossOriginProtection()`.
- **Commands & idempotency:** every state-changing endpoint is a `POST` requiring
  `Idempotency-Key` (1–200 UTF-8 bytes). Identical key + identical payload replays the saved
  receipt; identical key + different payload returns `409 key_reused`. Lost replies without
  the original body are recovered via `GET /command-receipt` with `Idempotency-Key` and
  `Command-Operation` (re-checking current caller grants).
- **Optimistic concurrency:** versioned `GET` responses return a quoted `ETag` (e.g.,
  `"4"`). Mutations send `If-Match: "4"` (missing → `428 version_required`; stale → `412
  version_changed`). One deliberate exception: `POST /handover` carries `baseRevision` in
  the JSON body (still returning `412 version_changed`). Composite checks also pin
  `caseVersion`, `openingVersion`, `permissionVersion`, or `bookingObservationId` in the
  request payload.
- **Strict decoding:** `core.ReadCommandBody` requires `application/json` (else `415
  json_required`), enforces body size limits (`16 KiB` standard, `64 KiB` evidence, `4 KiB`
  login, `2 MiB` CSV), rejects unknown JSON fields (`DisallowUnknownFields()`), and rejects
  trailing tokens.
- **Times & opaque references:** timestamps require RFC 3339 with explicit UTC offset
  (`2027-01-08T10:00:00+02:00`); calendar dates use facility local `YYYY-MM-DD`. Fields
  ending in `Ref` carry opaque hospital pointers (≤ 128 bytes for keys, ≤ 512 bytes for
  references) and must never contain patient names, diagnoses or contact details.
- **Pagination (4 explicit cursor shapes in `/v1`):**
  1. Standard queues (`/sources/{source}/issues`, `/tasks`, `/worklist`, `/openings`,
     `/openings/{opening}/candidates`, `/offers`, `/moves`): `?limit=1..100` (default `50`)
     + `?cursor=<base64url JSON>`, returns `{items, nextCursor}` (`null` at end).
  2. Workspace directory (`/workspace`): `?after=<caseUuid>`, returns `{..., nextCursor}`.
  3. Report cohorts (`/reports/cohorts`): `?after=<cohortUuid>` (pages of 50), returns `{items, nextAfter}`.
  4. Audit log (`/audit`): `?limit=1..200` + `?before=<cursor>` (newest first), returns `{items, nextCursor}`.
  *(Unpaginated bounded reads: `/released-bookings` returns up to 100 items; `/sources` takes
  `?from=YYYY-MM-DD&through=YYYY-MM-DD`, default `-14d..+60d`, max 366 days.)*
- **Errors:** JSON `{"code": "<snake_case_code>"}` (plus `signInUrl` on facility `401`,
  `currentVersion`/`caseId` on stale funding `412`, or `reason`/`owner` on funding `422
  requirements_unmet`). Never returns SQL messages or patient values.

| Status | Common `code` values | Client behaviour |
| --- | --- | --- |
| `400` | `invalid_body`, `invalid_idempotency_key`, `invalid_version`, `invalid_limit`, `invalid_cursor`, `unknown_operation` | Fix malformed input or header; do not retry unchanged |
| `401` | `sign_in_required`, `invalid_login`, `mfa_required` | Clear in-memory view and navigate top-level to `signInUrl` (`/auth/login`) |
| `403` | `not_permitted`, `csrf_required`, `facility_host_required`, `local_host_required`, `own_membership`, `separate_reviewer_required` | Refresh session/CSRF or stop; do not retry write |
| `404` | `not_found`, `follow_up_unavailable` | Non-enumerating: missing or outside caller's facility/case scope |
| `409` | `key_reused`, `resource_claimed`, `effects_fenced`, `higher_priority_candidate`, `offer_expired`, `offer_state_changed`, `imports_paused`, `booking_disabled` | Refresh current record or check `/command-receipt`; never resubmit blindly |
| `410` | `export_unavailable` | Export expired or revoked; request a new export if authorised |
| `412` | `version_changed`, `opening_version_changed`, `booking_observation_changed`, `generation_changed` | Reload resource (`GET`), show what changed, require explicit re-confirmation |
| `413` | `upload_too_large` | Reduce file within CSV/manifest limits |
| `415` | `json_required` | Send `Content-Type: application/json` |
| `422` | `requirements_unmet`, `source_observation_not_current`, `invalid_cutoff`, `booking_unreleased`, `permission_evidence_required` | Show exact unmet requirement and accountable owner; no clerk clinical override |
| `428` | `version_required` | Include quoted `If-Match` header from the last `GET` `ETag` |
| `500` / `503` | `request_failed`, `recovery_journal_unavailable` | For an interrupted POST, look up `GET /command-receipt` or retry identical command with same `Idempotency-Key` |

**Versioning:** additive-only changes inside `/v1` (new optional fields, new routes).
Breaking changes require `/v2`.

## Endpoints

**The complete machine-checked contract is [openapi.yaml](openapi.yaml)** (OpenAPI 3.1.0,
validated in CI by `tools/check_docs.py` for `$ref` integrity, zero unused components, and
100% 1:1 parity with all 77 routes in `internal/staff/{routes,server}.go`), accompanied by
workflow guides in [../api/README.md](../api/README.md).

| Area | Route count | Path prefix / endpoints |
| --- | --- | --- |
| Session & receipts | 4 | `/v1/login`, `/v1/session`, `/v1/logout`, `GET /command-receipt` |
| Hospital lists & sources | 8 | `/imports[/{import}]`, `/sources`, `/sources/{source}/issues[/{issue}/actions]`, `/sources/{source}/identity-links/{lookup,{entity}/replacements}`, `/sources/{source}/outcome-observations` |
| Verified intake | 5 | `/sources/{source}/intake-options`, `/sources/{source}/sessions`, `/sources/{source}/cases`, `/sources/{source}/cases/{case}/{waiting-observations,booking-identities}` |
| Work, clinical review & evidence | 7 | `/worklist`, `/workspace`, `/tasks[/{task}[/actions]]`, `/cases/{case}[/evidence]` |
| Releases, openings, reserve & offers | 18 | `/released-bookings`, `/bookings/{booking}/release-follow-up`, `/openings[/{opening}[/withdrawals,/candidates,/readiness-requests,/offers,/priority-departures]]`, `/cases/{case}/reserve-permissions`, `/offers[/{offer}[/responses]]`, `/priority-departures[/{departure}/decisions]` |
| Moves & patient contact | 9 | `/moves[/{move}[/submit,/execution-instructions,/reconciliations,/withdrawals,/patient-contact[/{attempt}/outcomes]]]` |
| Outcomes, finance & reports | 11 | `/cases/{case}/outcomes`, `/moves/{move}/slot-dispositions`, `/reports/{cohorts,sessions}`, `/finance/{queue,queries[/{query}/answers]}` |
| Site admin, duty & handover | 8 | `/members[/{staff}/actions]`, `/invitations[/{invitation}/withdrawals]`, `/audit`, `/duty`, `/handover` |
| Recovery & restricted export | 7 | `/recovery`, `/recovery/reviews[/{review}/resolutions]`, `/recovery/releases`, `/cases/{case}/exports`, `/exports/{export}[/revocations]` |

## Timeouts: what each side may safely do

| Call | Timeout | After a timeout the caller may |
| --- | --- | --- |
| Browser → `/v1` `GET` | `30s` server handler ctx | Retry safely (read-only, `no-store`) |
| Browser → `/v1` `POST` command | `30s` handler / `40s` write | Call `GET /command-receipt` with original `Idempotency-Key` + `Command-Operation`, or retry identical payload + key (`workspace/src/data/api.ts` auto-retries once on network `TypeError`); **never** generate a new key before checking receipt/current state |
| `POST /moves/{id}/execution-instructions` or `/patient-contact` | `30s` | Check `/command-receipt` or retry same key → server returns safe `verify_hospital_record` / `verify_contact_record`; staff verify the hospital record before acting |
| Server → OIDC IdP (discovery, token, JWKS) | `10s` (`CheckRedirect` disabled) | Challenge already consumed; browser restarts `/auth/login` |
| Server → SMTP provider | `15s` dial / `30s` send | Outbox worker retries with `attempt^2` min backoff (up to 8 attempts, then `quarantined`) |
| Server → PostgreSQL | `15s` startup / `30s` request / `5s` expiry sweep | Transaction rolls back atomically; client/worker retries safely |

## File contract: v1 full-session theatre list (`POST /imports`)

Multipart `form-data` with exactly two parts (`manifest` JSON ≤ 8 KiB; `roster` UTF-8 CSV
≤ 2 MiB, ≤ 1,000 data rows, LF or CRLF, exact bytes hashed):

```json
{
  "schemaVersion": 1, "kind": "full", "facilityId": "F1",
  "source": "theatre", "epoch": "E1", "sessionId": "S11",
  "fileId": "S11-7", "revision": 7,
  "windowStart": "2027-01-11T08:00:00+02:00",
  "windowEnd": "2027-01-11T12:00:00+02:00",
  "extractedAt": "2027-01-07T09:00:00+02:00", "rowCount": 1,
  "sha256": "dceebeaf2d010f65a2303d5dd52ac5c0f7876017c4b65e571b746d4a05fbf5d4"
}
```

```csv
bookingId,caseId,patientIssuer,patientId,roomId,surgeonId,startsAt,endsAt,procedure,side,state
B440,C731,H1,P4,R1,DR4,2027-01-11T08:00:00+02:00,2027-01-11T08:40:00+02:00,CATARACT,left,booked
```

Rules: exact header required; all 11 fields required and non-blank; `side` in
`{left, right}`; `state` in `{booked, cancelled, deferred}`; `startsAt < endsAt` within
`[windowStart, windowEnd]`; explicit RFC 3339 offsets; `rowCount` excludes header (header is
record 1, first booking is record 2); `sha256` equals lowercase hex SHA-256 of raw `roster`
bytes. Complete parser & rejection code table in [15-jobs.md](15-jobs.md#2-csv-and-manifest-validation-pipeline-sourcesimport_inputgo-import_workergo).

## External integrations and future adapter contract

| Service | We send | We get | Contract notes |
| --- | --- | --- | --- |
| Hospital OIDC IdP | Auth code + PKCE `S256` + `nonce` + `acr_values` | Signed ID token (`sub`, `aud`, `azp`, `nonce`, `acr`, `exp`, `email`, `email_verified`) | Strict HTTPS endpoints; redirects disabled on backchannel |
| SMTP provider | Plain-text zero-PII invitation or work-waiting notice | SMTP acceptance | Port 465 implicit TLS ≥ 1.2 or mandatory STARTTLS; SPF/DKIM/DMARC required on sender domain |
| Independent effect journal | Create-only marker `{facilityID}-{effectKey}.{booking\|contact}` + `generation` | Durable marker ref + `fresh` bool | `os.Root` + `O_CREAT\|O_EXCL` + file/dir `fsync` (`15-jobs.md`); regionally hosted object-lock store for multi-host HA |
| Future hospital scheduler adapter (`Later`) | Immutable `operationKey`, expected origin/destination observations + native revisions | Atomic commit/refusal decision + dual-end readback | Must prove: conditional check on both slots against competing hospital users, stable caller key retention across longest reconciliation window, definitive rejection lookup, and dropped-reply/delayed-request tests. Generic single-Appointment FHIR R4 updates alone do not qualify ([FHIR R4 HTTP](https://hl7.org/fhir/R4/http.html), [AWS idempotent APIs](https://aws.amazon.com/builders-library/making-retries-safe-with-idempotent-APIs/)) |

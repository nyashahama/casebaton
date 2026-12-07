# 03 Quality requirements

All targets apply to production at the stated load unless noted as pilot acceptance targets
pending site measurement. Each requirement has a concrete verification check.

## Load model

| Dimension | Pilot (1 busy facility, R0–R1) | Design point (100 equally busy facilities) |
| --- | --- | --- |
| Facilities (isolated deployments / tenants) | 1 | 100 |
| Operating rooms | 5 | 500 |
| Staffed sessions per operating day | 10 (2/room × 250 days = 2,500/yr) | 1,000 (250,000/yr) |
| Planned elective cases per year | 15,000 (6 cases/session) | 1,500,000 |
| Stored workflow/history rows per year (~20/case) | ~300,000 (before access audit) | ~30,000,000 |
| Concurrent signed-in staff sessions | 30 | 3,000 (30/facility) |
| Peak daily roster import burst | 1 list of 60 rows (≤ 1,000 max) | 100 daily lists of 60 rows over 5 min (20 rows/s) |
| Active openings / offers / moves at once | ≤ 20 | ≤ 2,000 |

These figures are engineering test inputs independent of any commercial forecast. Single-site
isolation means the design point scales horizontally by adding isolated per-facility stacks
or partitioning multi-tenant workers only if a hospital group later contracts for shared
hosting.

## Response time

| Operation | Target | Check |
| --- | --- | --- |
| Filtered coordinator worklist (`GET /worklist`, `GET /tasks`, `GET /workspace`) | p95 ≤ 2.0 s end-to-end (p95 ≤ 300 ms server + PG time) at 30 concurrent staff + active import | Load benchmark (`18-runtime.md` §5) measuring browser, API and DB timings separately |
| Interactive local commands (`POST /evidence`, `/offers`, `/responses`, `/submit`, `/reconciliations`) | p95 ≤ 2.0 s end-to-end (p95 ≤ 300 ms server time), excluding external hospital I/O | Same benchmark on pilot workstation hardware and hospital network |
| Full-session CSV import publication (60 rows, up to 1,000 max) | p95 ≤ 5 s from `202 Accepted` to `published` or `rejected` | Import worker timing metrics (`sources.ProcessNextImport` 300 ms poll loop) |
| Offer expiry sweep lag | ≤ 2 s past `offer.expires_at` | `expireOffers` 1 s ticker + `offers.ExpireDueOffers` batch tests |
| Lost hospital acknowledgement to visible duty-queue ownership | Immediate on detected ambiguity; submitted unacknowledged attempts visible within ≤ 60 s | Failure injection in V06 (`11-operations.md`) |
| Stale source enforcement | Immediate on the first command after `observed_at + list_max_age <= now()` | Clock-advance test proving SQL gate rejects even if browser has not refreshed |
| Marketing site (`site/`) client JS budget | ≤ 60 KB gzipped on `/`; ≤ 20 KB gzipped on all other pages | Automated build gate in `site/scripts/check.ts` |

## Availability

- **Staff API and browser app:** 99.5% monthly during facility-agreed staffed hours (≈ 1.8 h
  downtime/month on a 12-hour staffed weekday schedule), measured by an external synthetic
  uptime probe.
- **Separate reporting of degraded minutes:** unplanned downtime, stale-source minutes and
  frozen-booking (`booking_enabled = false` or `EffectsFenced = true`) minutes are reported
  separately.
- **Graceful operational degradation:** a hospital can continue running its official theatre
  list during any CaseBaton outage. Turning off `booking_enabled` or `offers_enabled` keeps
  readback, worklists and unresolved-move reconciliation fully operational.

## Accessibility and clinical workstation conditions

- **Web accessibility:** WCAG 2.2 AA across `workspace/` and `staffweb/` (`/staff`).
  Verified by keyboard-only pass (`rehearsal.mjs` verifies skip-to-content focus), zero
  horizontal overflow at 390 px mobile and 1280/1440 px desktop (`workspace/test/live.mjs`),
  semantic landmarks, `aria-live` status banners, and native `<dialog>` modals.
- **No colour-only status:** every status badge, readiness indicator, hold banner and
  due-time pill pairs colour with an explicit text label (and dot/icon shape).
- **Low-vision & patient accessibility:** patients never need a portal account; outreach uses
  a staffed phone/in-person channel in their preferred language with recorded accessibility
  and transport/escort notes, rehearsed with low-vision and non-English-preferring
  participants in Slice 1.
- **Shared workstation safety:** zero patient data in `localStorage`, `sessionStorage` or
  browser caches (`Cache-Control: no-store`); automatic session & case revalidation on
  `focus`, `pageshow`, `visibilitychange`, and every 30 s; instant DOM scrub on logout or
  grant revocation.

## Supported devices and browsers

- **Staff workstations & tablets/phones:** latest two versions of Chrome, Edge, Safari and
  Firefox, desktop (≥ 1280 px) and mobile/tablet (390 px+), on hospital-grade networks.
- **Offline handbook (`docs/handbook.html`):** opens standalone from disk in any modern
  browser with zero network calls and prints cleanly to A4 (`@media print`).

## Recovery and data loss

| Data | Recovery point (RPO — max loss) | Recovery time (RTO) |
| --- | --- | --- |
| Primary PostgreSQL 18 database | ≤ 15 minutes (continuous WAL archiving / PITR; shorter if site requires) | ≤ 4 hours to verified safe service |
| Independent booking effect journal (`generation` + markers) | **0** for every issued booking handoff or patient contact (write-once `O_CREAT|O_EXCL` + file & directory `fsync` on independent storage) | Independent of DB restore; survives DB rollback |
| Erasure suppression register | **0** (replicated copy outside primary DB reapplied after restore) | Reapplied before resuming live writes |

Proved by `tools/check_schema.py` (CI dump/restore + SHA-256 verification), the design
journal-restore check, and the site's pre-live & periodic V09 restore drill
([11-operations.md](11-operations.md#proving-restores-work-v09-restore-drill)).

## Protocol, isolation and accounting correctness

| Invariant | Target | Automated proof |
| --- | --- | --- |
| Unsafe second offer while hospital outcome is pending/moved/split | **0%** (0 of 20 reachable states) | `tools/check_protocol.py` (every `make test`) |
| Overlapping enforcing room/surgeon or duplicate person claims | **0%** (`23P01` / `23505`) | `tools/check_claims.py`, `db/tests/booking_and_outcomes.sql` |
| Cross-facility read or write as runtime role `casebaton_app` | **0%** (forced RLS fails closed when `app.facility` unset) | `db/tests/access.sql`, `db/tests/staff_access.sql` |
| SQL query drift against migrated schema | **0** mismatches across ≥ 250 prepared queries | `TestQueriesMatchSchema` (`make test-go`) |
| Package boundary violation | **0** forbidden imports across `internal/staff/*` | `TestPackageBoundaries` (`make test-go`) |
| API route documentation / OpenAPI drift | **0** undocumented or stale routes across all 77 routes | `tools/check_docs.py`, `make test-api` |
| Double-counting a moved date as an additional completed operation | **0%** (only distinct reconciled register entries count) | `internal/staff/outcome_reporting_regression_test.go` |

## Economics and operating cost

| Item | Target / assumption | Notes |
| --- | --- | --- |
| Single-facility hosting footprint | 1 Linux VM (2 vCPU, 4 GB RAM, SSD + independent backup/journal volume) | Runs Caddy + `casebaton-staff` + PostgreSQL 18 via Docker Compose (`deploy/`) |
| Commercial viability threshold | Verified net incremental facility contribution > total coordination + service cost | Measured in Slice 4 using reconciled collections less reversals, lens, consumables and staff overtime ([04-feasibility.md](04-feasibility.md#unit-economics)) |

## Locale, currency and time

- **Locale:** South African English (`en-ZA` handbook, `en-GB` date formatting in staff UI);
  patient outreach records preferred language per case.
- **Time:** stored exclusively in UTC (`timestamptz`) and formatted in the facility's IANA
  time zone (`facility.timezone`, pilot `Africa/Johannesburg`, UTC+02:00). API timestamps
  must carry an explicit RFC 3339 offset; date-only coverage fields (`validFrom`,
  `validThrough`, `postedOn`, `settledOn`) use the facility calendar (`YYYY-MM-DD`). All
  time intervals are finite, non-empty, half-open `[start, end)` (`finite_slot()`).
- **Currency:** ISO 4217 3-letter uppercase code (pilot `ZAR`) with integer minor units
  (`amount_minor bigint`, e.g. cents) — never floating point.

## Limits

| Limit | Enforced value | Where enforced & behaviour |
| --- | --- | --- |
| HTTP POST body ceiling | `10 MiB` (global `MaxBytesReader`) | `internal/staff/server.go:161` |
| Standard JSON command body | `16 KiB` (strict, unknown fields rejected) | `core.ReadCommandBody` → `400 invalid_body` |
| Evidence JSON body (`/cases/{case}/evidence`) | `64 KiB` | `cases/readiness_evidence.go`, `funding_evidence.go` → `400` |
| Rehearsal login body (`/v1/login`) | `4 KiB` | `internal/staff/session.go` → `400 invalid_login` |
| Roster CSV upload | Manifest ≤ `8 KiB`, CSV ≤ `2 MiB` (`2,097,152` B), ≤ `1,000` data rows | `sources/import_input.go` + `roster_upload` CHECK → `413` / `400` / `rejected` |
| `Idempotency-Key` | 1–200 UTF-8 bytes, no control chars | `core.IdempotencyKey` → `400 invalid_idempotency_key` |
| Hospital key (`ValidKey`) / free-text ref (`ValidReference`) | ≤ `128` bytes / ≤ `512` bytes, no NUL/control chars | `core/format.go` → `422` |
| Queue pagination (`limit`) | `1..100` (default `50`); audit `1..200`; cohorts fixed `50`; released bookings `100` | `core.ReadPage`, `read_audit`, `report_cohorts` → `400 invalid_limit` |
| `/sources` date window | ≤ `366` days (default `-14d..+60d`) | `sources/source_directory.go` → `400` |
| Staff session lifetime | `min(id_token.Expiry, 8 hours)` | `internal/staff/session.go` |
| OIDC login challenge TTL | `5 minutes` | `staff_login_challenge` + `__Host-casebaton_login` cookie |
| One-time handoff / contact instruction window | `≤ 2 minutes` (and `≤ opening.usable_until`, `≤ observed_at + 5m`, `≤ observed_at + list_max_age`) | `offers/move_handoff.go`, `offers/patient_contact.go` |
| Policy `offerWindowMinutes` | `1..1,440` minutes | `offers/offer_create.go` |
| Duty assignment horizon / handover body | ≤ `14 days` ahead / ≤ `4,000` chars | `admin/duty.go`, `handover_note` CHECK |
| Priority departure reason / note | `10..500` chars / ≤ `500` chars | `offers/priority_departure.go`, `priority_departure` CHECK |
| Invitation lifetime / email retries | `14 days` / `8` attempts (`n²` min backoff, then `quarantined`) | `staff_invitation`, `outbox/email.go` |
| HTTP request / server timeouts | `30s` handler ctx; `5s` header / `30s` read / `40s` write / `60s` idle | `cmd/casebaton-staff/main.go`, `server.go` |

## Observability retention

Process logs (opaque route + SQLSTATE/error type only, zero patient data): 30 days.
Metrics and uptime probes: 13 months. Database `audit_event`, `command_receipt`,
`readiness_evidence`, `move_reconciliation` and `operative_register_revision` rows follow
the hospital's POPIA-approved `retention_rule` table per data class (never shorter than the
hospital's clinical/financial audit period).

## Security maintenance

- Dependencies strictly pinned (`go.sum`, `staffweb/package-lock.json`,
  `workspace/package-lock.json`, `site/package-lock.json`, hash-locked `requirements-dev.txt`).
- Critical dependency vulnerabilities patched and rebuilt within 7 days of fix availability;
  high within 30 days (`govulncheck`, `npm audit`, base image rebuilds for `postgres:18-bookworm`,
  `caddy:2`, `distroless/static-debian12`).
- Every PR runs full CI verification on the reference Ubuntu 26.04 platform.

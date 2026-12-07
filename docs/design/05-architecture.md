# 05 Architecture and technology

## Components

![Container diagram showing the staff browser, Caddy HTTPS proxy, single-facility Go staff process, migrator, PostgreSQL 18 over Unix socket, independent booking journal, OIDC identity provider and SMTP.](../diagrams/containers.svg "One Go staff binary per facility serves the embedded React UI, the /v1 API and three background workers over loopback behind Caddy. PostgreSQL 18 listens only on a private Unix socket. Before any hospital handoff or patient contact, an independent write-once journal marker must commit outside database rollback.")

```text
 ┌─────────────────────────┐  HTTPS (__Host- cookie + CSRF)  ┌──────────────────────────┐
 │ Staff browser           │ ──────────────────────────────▶ │ Caddy 2 (ports 80, 443)  │
 │ workspace/ (/) & /staff │ ◀────────────────────────────── │ auto TLS · zstd / gzip   │
 │ React 19 · zero storage │                                 └────────────┬─────────────┘
 └─────────────────────────┘                                              │ 127.0.0.1:8090
                                                                          ▼
 ┌─────────────────────────┐  OIDC + PKCE + MFA (HTTPS)      ┌──────────────────────────┐
 │ Hospital OIDC IdP       │ ◀─────────────────────────────▶ │ casebaton-staff (Go)     │
 └─────────────────────────┘                                 │  embedded UI · /v1 API   │
 ┌─────────────────────────┐  TLS 465 / STARTTLS (no PII)    │  import · expiry · mail  │
 │ SMTP mail provider      │ ◀────────────────────────────── │  workers (3 goroutines)  │
 └─────────────────────────┘                                 └─────┬──────────────┬─────┘
                                         Unix socket               │              │ O_CREAT|O_EXCL
                                         (/run/postgresql)         ▼              ▼
 ┌─────────────────────────┐  casebaton_owner                ┌───────────┐  ┌───────────────┐
 │ casebaton-migrate (CLI) │ ──────────────────────────────▶ │ PG 18.6   │  │ Effect journal│
 │ up · provision · grants │  (network_mode: none)           │ RLS+GiST  │  │ (survives DR) │
 └─────────────────────────┘                                 └───────────┘  └───────────────┘
```

| Component | Owns | Communicates by | Deploys / scales |
| --- | --- | --- | --- |
| `casebaton-staff` (`cmd/casebaton-staff`) | Single-facility `/v1` API, OIDC/rehearsal sessions, embedded React UIs (`/` and `/staff`), list-import worker, offer-expiry worker, email outbox worker | Loopback HTTP from Caddy; PostgreSQL via Unix socket/TLS as `casebaton_app`; HTTPS to OIDC IdP; TLS/STARTTLS to SMTP; filesystem/storage API to booking journal | One stateless distroless binary per facility; horizontal web scaling possible once workers use `SKIP LOCKED` + advisory locks (already implemented) |
| `casebaton-migrate` (`cmd/casebaton-migrate`) | Hash-verified forward-only SQL migrations (`001`–`023`) and atomic facility provisioning (`site.json`) | PostgreSQL as `casebaton_owner` via Unix socket/TLS | One-shot `setup` container run before app start and after upgrades |
| PostgreSQL 18.6 (`db/`) | All 80 workflow/governance tables, 2 views, 71 functions, forced RLS policies, `btree_gist` exclusion claims, `SECURITY DEFINER` authority/lock helpers, immutable audit/history triggers | Private Unix socket (`network_mode: none` in Compose) or `verify-full` TLS | Managed or single-host primary + continuous WAL PITR backups |
| Independent effect journal | Write-once markers (`{facilityID}-{effectKey}.{booking\|contact}`) and facility `recovery_generation` outside DB rollback | `offers.BookingEffectJournal` / `ContactEffectJournal` interface (`DirectoryBookingJournal` on independent volume; object-lock store for cloud HA) | Separately protected storage & retention boundary |
| Staff browser (`workspace/`, `staffweb/`) | 9 role workspaces (`/`) and legacy upload/funding app (`/staff`); optimistic version prompts and receipt recovery | Same-origin HTTPS JSON (`/v1/*`); zero patient data in browser storage | Built by Vite 8, embedded into `casebaton-staff` via `staffweb/embed.go` (`//go:embed dist`) |
| Marketing site (`site/`) | Public landing pages, product/security/pilot/notes pages, offline `handbook.html` copy | Static prerendered Preact MPA; zero DB or API access | Decoupled static/edge deploy |

### Internal Go package boundaries

![Enforced downward package dependency graph inside internal/staff, verified statically by TestPackageBoundaries.](../diagrams/packages.svg "Imports run strictly downward toward core. TestPackageBoundaries parses every non-test Go file under internal/staff and fails CI on any forbidden import.")

| Boundary | Go package | Owns writes to | Allowed internal imports |
| --- | --- | --- | --- |
| Wiring & HTTP | `internal/staff` | `staff_session`, `staff_login_challenge` | All workflow packages |
| Core plumbing | `internal/staff/core` | `command_receipt`, `audit_event` | *(none — leaf package)* |
| Staff email delivery | `internal/staff/outbox` | `outbox_event`, `delivery_attempt`, `staff_profile.work_noticed_until` | `core` |
| Access & site policy | `internal/staff/admin` | `staff_profile`, `staff_invitation`, `duty_assignment`, `handover_note`, membership via `SECURITY DEFINER` functions | `core`, `outbox` |
| Hospital observations | `internal/staff/sources` | `theatre_session`, `person`, `operative_case` (intake), `source_entity`, `identity_link_revision`, `source_observation`, `roster_import`, `roster_upload`, `booking`, `booking_observation`, `source_issue` | `core` |
| Cases & readiness | `internal/staff/cases` | `readiness_evidence`, `work_task`, `case_assignment` updates, `operative_case` version bumps | `core` |
| Offers, moves & recovery | `internal/staff/offers` | `capacity_release`, `opening`, `reserve_permission`, `eligibility_decision`, `eligibility_evidence`, `offer`, `offer_response`, `offer_person_claim`, `offer_resource_claim`, `booking_move`, `move_attempt`, `effect_marker_reference`, `move_handoff`, `move_reconciliation`, `contact_hold`, `contact_attempt`, `contact_outcome`, `priority_departure`, `recovery_gate`, `recovery_review`, `restricted_export` | `core`, `cases` |
| Outcomes & reporting | `internal/staff/outcomes` | `operative_register_entry`, `operative_register_revision`, `slot_disposition`, `finance_posting`, `finance_settlement`, `finance_query`, `reporting_cohort*`, `report_run`, `report_measure` | `core`, `offers`, `sources` |

**Command-to-effect flow:** every authenticated `/v1` request runs inside one `sql.Tx`
(`core.BeginFacility`, `READ COMMITTED`, `set_config('app.facility', $1, true)`). The
handler verifies grants and `If-Match` version, acquires deterministic locks, writes the
domain change, `command_receipt`, `audit_event` and any `outbox_event` in the same commit,
and replies only *after* `tx.Commit()` succeeds. Before issuing a booking handoff or
patient-contact instruction, the handler writes a create-only marker to the independent
effect journal so a database restore can never duplicate a real-world action.

**Background worker flow:** three goroutines inside `casebaton-staff` claim durable rows in
PostgreSQL using `FOR UPDATE SKIP LOCKED` (and per-facility advisory locks for work-notice
sweeps): `ProcessNextImport` (300 ms idle), `ExpireDueOffers` (1 s ticker, batch 20), and
`QueueWorkNotices` (1 min) + `DeliverNextEmail` (5 s idle, 2 min lease, quadratic backoff).

## Decision records

Expensive-to-reverse choices. Append new records with dates when field evidence changes a
decision.

| ADR | Decision | Alternatives | Why | Reversal cost | Revisit when |
| --- | --- | --- | --- | --- | --- |
| 1 | **Hospital owns the official booking** — CaseBaton keeps versioned observations and local coordination state | Replace the hospital scheduler; read-only dashboard | Replacing the scheduler requires controlling every emergency/ward path; dashboards lack durable ownership | H | A facility contracts for CaseBaton as its sole scheduler over all write paths |
| 2 | **Start with staff-mediated execution** (`booking_mode = 'staff_mediated'`) + dual-end readback | Direct FHIR/HL7 booking writes from day one | Moving one patient changes two bookings; generic single-Appointment APIs risk split-brain or double-booking | M | Hospital provides an atomic conditional move API passing dropped-reply & competing-edit tests (`08-interfaces.md`) |
| 3 | **Keep the transactional core together** — one modular Go binary + PostgreSQL 18 (the modular-monolith discipline popularized by [Spring Modulith](https://spring.io/projects/spring-modulith)) | Microservices; separate worker broker (Kafka/Redis) | Single commit boundary guarantees atomic claims + receipts + audit + outbox; `TestPackageBoundaries` enforces modularity | M | Measured worker contention or independent connector isolation justifies splitting |
| 4 | **One offer at a time with persistent claims on uncertain moves** | Parallel/mass reserve SMS; TTL-expiring locks | Mass outreach and expiring locks create races outside staff control; verified by 20-state model (`check_protocol.py`) | M | Measured reconciliation age stays high after staffing/window tuning (requires separate fairness design) |
| 5 | **Facility is the strict tenant, process and identity boundary** (`app.facility` + forced RLS + one binary/site) | Group-wide shared patient index & multi-tenant memory | Avoids cross-facility identity linkage, POPIA s. 57 repurposing, and cross-site disclosure risks | H | Hospital group establishes lawful group-wide identity governance and signed agreements |
| 6 | **Record human attestations; keep clinical judgement human** | Predictive no-show / readiness ML scoring | Keeps clinicians accountable, avoids SAHPRA SaMD clinical-decision-support triggers and opaque false confidence | M | Separate clinical safety case & SAHPRA regulatory evaluation |
| 7 | **Separate operation, booking, patient benefit and revenue** (`session-report/v3`) | Count accepted offers or moved bookings as extra volume | Moving B earlier while B's old slot sits idle adds zero operations; honest reporting protects clinical/commercial trust | H | Never relax; extend cohort strata as specialties expand |
| 8 | **Transactional outbox, scoped `command_receipt` and `inbox_event` deduplication** | Fire-and-forget synchronous calls; separate broker | Distinguishes lost request from lost reply without double-executing writes | L | Measured outbox volume exceeds single-Postgres polling throughput |
| 9 | **Fence external effects across DB restore with an independent write-once journal & recovery generation** | Rely solely on DB outbox & backups | DB PITR rolls back the outbox; external journal markers survive restore and force readback before resuming | M | Hospital supplies an independently audited durable move & contact register proven equal in a V09 restore drill |
| 10 | **Go 1.26 backend with minimal dependencies** (`pgx/v5`, `go-oidc/v3`, `oauth2`) | Django/Python; TypeScript/Node; Rust | Single static `CGO_ENABLED=0` binary, trivial distroless packaging, crisp transaction & worker concurrency, tiny CVE footprint | H | Team composition changes decisively |
| 11 | **Client-rendered React 19 + Vite embedded in Go (`embed.FS`), zero SSR server** | Next.js App Router SSR; server-rendered HTML templates | Dynamic case URLs resolve cleanly from static assets on one origin with zero production Node process | M | Hospital workstation benchmarks show first-load latency fails the 2 s target due to JS parse |
| 12 | **Single-host zero-network PostgreSQL via shared Unix socket + Caddy (`service:caddy`)** | Exposed TCP Postgres + managed load balancer | Zero network attack surface on PostgreSQL; automatic HTTPS; trivial hospital on-prem or SA cloud VM deploy | L | Multi-host HA failover requires managed PG 18 with `PGSSLMODE=verify-full` |
| 13 | **SQL-enforced invariants (`SECURITY DEFINER` locks, triggers, `btree_gist`, forced RLS)** | Application-only business validation | Protects claims, append-only history, membership self-escalation and funding validity even under direct SQL or handler bugs | H | Never weaken core invariants; add new rules via forward-only migrations |
| 14 | **Dual-control priority departure (`decided_by <> requested_by`) bound to `opening_version`** | Clerk free-text override; silent queue skipping | Protects clinical waiting-list fairness while accommodating real-world operational exceptions with full audit | L | Site policy adopts a different clinical governance board rule |
| 15 | **Zero browser storage for live patient records (`Cache-Control: no-store`, in-memory React state)** | IndexedDB / `localStorage` offline cache | Hospital workstations are shared across shifts; avoids residual patient data on logout or revocation | M | A future offline clinical capture mode requires encrypted per-user device storage & threat review |

## Technology

Exact versions pinned and enforced by `tools/check_toolchain.py` and `.github/workflows/test.yml`:

| Concern | Choice | Pinned version | Licence |
| --- | --- | --- | --- |
| Backend language | Go (`CGO_ENABLED=0`, `GOWORK=off`) | `1.26.11` | BSD-3 |
| HTTP & CSRF | Go stdlib `net/http` `ServeMux` + `CrossOriginProtection` | stdlib | BSD-3 |
| PostgreSQL driver | `github.com/jackc/pgx/v5` (`stdlib`) | `v5.10.0` | MIT |
| OIDC / OAuth2 | `github.com/coreos/go-oidc/v3`, `golang.org/x/oauth2` | `v3.22.0` / `v0.38.0` | Apache-2.0 / BSD-3 |
| Database | PostgreSQL + `btree_gist` | `18.6` | PostgreSQL |
| Reverse proxy | Caddy | `2` | Apache-2.0 |
| Runtime container | `gcr.io/distroless/static-debian12` | Debian 12 | Apache-2.0 |
| Staff workspaces & `/staff` | React, TypeScript, Vite (+ TanStack Router in `/staff`) | `19.3.1` / `7.0.2` / `8.4.1` / `1.171.0` | MIT |
| Marketing site (`site/`) | Preact + `preact-render-to-string` (authored against React 19 types) | `11.3.0` / `6.8.3` | MIT |
| Browser E2E harness | `playwright-core` (dev/test only) | `1.59.1` | Apache-2.0 |
| Node / npm | Node LTS + npm | `24.15.0` / `11.12.1` | MIT / Artistic-2.0 |
| Tooling & handbook | Python + hash-locked `Markdown` + Graphviz + DejaVu Sans | `3.14.4` / `3.10.2` / `14.1.2` / `2.37` | PSF / BSD / EPL |

Dependency policy: prefer the standard library; keep Go direct dependencies minimal; pin
every hash (`go.sum`, `package-lock.json`, `requirements-dev.txt`); keep browser test
runners out of production images.

## Operating environment

| Environment | Where | Purpose |
| --- | --- | --- |
| **Local dev & rehearsal** | Developer Linux machine: checkout-private Unix-socket PG 18.6 (`.casebaton/`), loopback `casebaton-staff`, `.casebaton/mail/`, independent XDG rehearsal journal | Development, synthetic two-staff rehearsal (`make staff`) |
| **Automated test & CI** | Disposable Unix-socket PG 18.6 clusters in `/tmp` on Ubuntu 26.04 (`make test`, `.github/workflows/test.yml`); never touches dev or live DBs | Full schema, race, restore, Go, JS, API contract & docs verification |
| **Staging** | Single regional Linux host matching production (`deploy/compose.yaml`), separate OIDC test realm, synthetic data only | Pre-release checks, V01–V13 rehearsal, restore drills |
| **Production (pilot)** | One regional Linux host (South Africa preferred, governed by site POPIA transfer assessment) running Caddy + distroless `casebaton-staff` + Unix-socket PostgreSQL 18 + independently protected journal & encrypted offsite backups | Live single-facility operation (`R0` shadow → `R1` supervised) |

**Who operates it:** hospital theatre lead owns list/shift/communication exceptions;
clinicians/practices own clinical & funding attestations; platform operator owns releases,
PostgreSQL backups, restore drills and telemetry; site information officer owns POPIA
governance and data rights.

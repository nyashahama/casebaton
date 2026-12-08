# CaseBaton engineering design

CaseBaton coordinates elective theatre-list recovery for private hospitals—starting with
adult elective cataract surgery in South African private facilities. When a booked case
drops off an upcoming list, CaseBaton tracks follow-up for the displaced patient, verifies
that the freed theatre time is genuinely staffed, screens opted-in reserve patients against
dated clinical, anaesthesia, resource and funding evidence, makes one expiring offer,
protects both slots locally while a named hospital booker changes the hospital's official
list, reconciles both ends against hospital readback, and links the operative register and
finance ledger so earlier service and additional completed operations are reported
separately.

## Status

**Design v2.0: complete, build-verified, and pilot-qualification ready (Slice 0–3 contract).**
Everything below is the agreed, zero-ambiguity engineering contract matching the shipped
Go 1.26 backend, PostgreSQL 18 schema (`001`–`024`), React 19 role workspaces (`workspace/`
and `/staff`), static marketing site (`site/`), and single-host Docker Compose deployment
(`deploy/`). Code that disagrees with the design is a bug in one of them; fix whichever is
wrong, in the same pull request.

*v2.0 build-verified expansion:* unifies CaseBaton's domain, booking-protocol, safety,
evaluation and operations design into the complete 18-chapter engineering flow plus
implementation-level contracts for every shipped package — [14-domain.md](14-domain.md)
(exact validation rules, complete Go error-code catalog, SQL/Go safety gates, transition
guard tables, candidate ranking and `session-report/v3` algebra), [15-jobs.md](15-jobs.md)
(the three concurrent worker loops, CSV/manifest validation pipeline, independent booking
journal filesystem protocol and transactional email templates), [16-web.md](16-web.md)
(exact HTTP middleware order, security headers, CSP, host/CSRF guards, body limits and
77-route dispatch map), [17-frontend.md](17-frontend.md) (all 9 role workspaces, demo vs
live zero-storage architecture, DST-safe facility wall-clock conversion, design tokens and
marketing site build gates), [18-runtime.md](18-runtime.md) (CLI flags, env catalog, PG
role hardening, Docker Compose network isolation, verification harness and load-test spec),
and machine-checked [openapi.yaml](openapi.yaml) (OpenAPI 3.1.0 covering all 77 routes).

### Machine-checked parts

| Artifact | Check |
| --- | --- |
| [db/migrations/001–024](../../db/README.md) + [grant_runtime.sql](../../db/grant_runtime.sql) + `db/tests/*.sql` | Applied to a disposable Unix-socket PostgreSQL 18.6 cluster as `casebaton_owner`, exercised as non-owner `casebaton_app`, race-tested with two live clients, dumped and restored with per-table SHA-256 verification (`tools/check_schema.py`, `tools/schema_races.py`, `make test`) |
| [tools/check_claims.py](../../tools/check_claims.py) | Two-client PostgreSQL 18 `btree_gist` overlap exclusion, person-claim uniqueness, forced RLS and unguarded negative control (`make test`) |
| [tools/check_protocol.py](../../tools/check_protocol.py) | Exhaustive BFS exploration of the 20 reachable booking-protocol states proving zero unsafe second offers, plus two weakened negative controls (`make test`) |
| `internal/staff/queries_test.go` | Extracts every SQL query across `internal/staff`, prepares each against the migrated PostgreSQL 18 schema as `casebaton_app`, and checks column scan counts (`make test-go`) |
| `internal/staff/boundaries_test.go` | AST-verifies the one-way downward package dependency DAG across `internal/staff/*` (`make test-go`) |
| [openapi.yaml](openapi.yaml) + [docs/api/README.md](../api/README.md) | Validated for OpenAPI 3.1 structure, `$ref` integrity, zero unused components, and exact 1:1 parity with all 77 registered HTTP routes (`tools/check_docs.py`, `make test-docs`) |
| `docs/diagrams/*.dot` + `docs/**/*.md` | Recompiles all nine Graphviz SVGs, checks every local link and heading anchor, and verifies [docs/handbook.html](../handbook.html) is byte-current (`tools/render_handbook.py --check`, `make test-docs`) |
| `internal/staff/http_contract_test.go` | Exercises every registered `/v1` route over loopback HTTP for 2xx responses and verifies signed-out `401` + `Cache-Control: no-store` on the running binary (`make test-api`) |
| `staffweb/test/rehearsal.mjs`, `workspace/test/live.mjs`, `staffweb/test/facility-login.mjs` | Real Chromium E2E proof of OIDC login, rejected/corrected uploads, `412` stale saves, lost-reply receipt recovery and live grant revocation (`make test-staff-browser`) |

### Open inputs (need the real hospital, not more design)

These do not block engineering verification or synthetic rehearsals; each has a site owner
and a gate before moving from shadow operation (`R0`) to supervised live moves (`R1`).

| Input | Where it lands | Owner | When |
| --- | --- | --- | --- |
| Baseline cancellation yield, staffed openings, waiting times & staff effort (8-week audit) | 01 §Baseline, 04 §Evaluation | Hospital operations lead | Slice 0 |
| Hospital list source, session coverage, identifier epoch & dual-end readback proof (Spikes S1–S4) | 04 §Spikes, `site.json` | Hospital list owner & integration lead | Slice 0–2 |
| Scheme approval date/provider portability & funding authority freshness rules | 04 §Spikes (S3), `site.json` | Facility funding lead & practice sponsor | Slice 0–2 |
| Approved OIDC issuer, MFA `acr` class, verified email claim & named staff grants | 10 §Identity, `deploy/.env`, `site.json` | Site identity administrator | Before Slice 2 |
| POPIA responsible-party/operator contracts, GN 7198 role assessment, retention & hosting region | 10 §POPIA, `retention_rule` | Site information officer & legal advisers | Before live patient data |
| Independent write-once effect journal storage, key ownership & V09 restore drill sign-off | 11 §Proving restores work, 15 §Journal | Platform operator & theatre lead | Before Slice 3 (`booking_enabled`) |
| Actual site pricing, reconciled ledger definitions & marginal contribution threshold | 04 §Economics, 04 §Decision to expand | Finance lead & product owner | Before Slice 4 rollout |

### Changing the design

- Any behaviour change updates the relevant chapter (and `openapi.yaml`, `docs/api/*.md`,
  `db/migrations/`, `docs/diagrams/*.dot`, and `docs/handbook.html`) in the same pull
  request as the code.
- Expensive-to-reverse choices get a new decision record in [05-architecture.md](05-architecture.md#decision-records).
- Schema changes add the next sequential forward-only file in `db/migrations/NNN_*.sql`
  (never editing an applied migration) and reapply `db/grant_runtime.sql` when adding
  tables or functions.
- Run `make handbook && make test` before opening a pull request.

## Documents

| # | Doc | Covers |
| --- | --- | --- |
| 01 | [01-context.md](01-context.md) | Current situation and baseline, system boundary, releases (`R0`/`R1`/Later), constraints, conflict resolution |
| 02 | [02-use-cases.md](02-use-cases.md) | All 24 use cases (`UC1`–`UC24`): actor, inputs, rules, result, failure, agreed examples |
| 03 | [03-quality.md](03-quality.md) | Load model, response times, availability, accessibility, devices, RPO/RTO, correctness, limits, security maintenance |
| 04 | [04-feasibility.md](04-feasibility.md) | Options compared, unit economics, site qualification spikes (`S1`–`S5`), evaluation & reporting method, delivery slices |
| 05 | [05-architecture.md](05-architecture.md) | Components, package DAG, command-to-effect flow, 15 decision records (`ADR-1`–`ADR-15`), pinned stack, operating environments |
| 06 | [06-data.md](06-data.md) | Conventions, all 49 tables & 2 views, ER diagram, PostgreSQL 18 guarantees, 5-field task identity, migrations, retention, roles |
| 07 | [07-rules.md](07-rules.md) | Where rules live, state machines, 16 transactions (`T1`–`T16`), duplicates, concurrency, readback outcomes, 6 safety invariants |
| 08 | [08-interfaces.md](08-interfaces.md) | `/v1` API conventions, pagination, error codes, timeouts, v1 CSV/manifest spec, OIDC/SMTP/journal & adapter contracts |
| 09 | [09-interaction.md](09-interaction.md) | Workstation UX principles, 9 role workspaces & `/staff` screens, ASCII wireframes, UI states, two-staff rehearsal protocol |
| 10 | [10-security.md](10-security.md) | OIDC/MFA & cookies, complete 11-role × capability matrix, 5-layer enforcement, POPIA & GN 7198, audit, SSDF, threats |
| 11 | [11-operations.md](11-operations.md) | Release pipeline, site controls, monitoring, zero-PII logging, failure matrix, backups, restore drill, verification matrix (`V01`–`V13`) |
| 12 | [12-events.md](12-events.md) | All 42 command receipts, outbox events & delivery attempts, inbox deduplication, audit events, journal effect markers |
| 13 | [13-flows.md](13-flows.md) | Today versus with CaseBaton; 11 Mermaid sequence diagrams and 3 Graphviz workflow diagrams across every critical path |
| 14 | [14-domain.md](14-domain.md) | Exact ID/time/reference formats, complete error-code catalog, SQL/Go safety gates, transition guards, candidate & report math |
| 15 | [15-jobs.md](15-jobs.md) | All 3 Go worker loops, CSV/manifest validation & problem codes, booking journal filesystem protocol, transactional email templates |
| 16 | [16-web.md](16-web.md) | Exact 10-step HTTP middleware stack, security headers/CSP, body caps, SPA routing, `core.RunCommand`, 77-route map |
| 17 | [17-frontend.md](17-frontend.md) | `workspace/` 9-role router, `staffweb/` `/staff`, `site/` prerendered MPA, demo vs live store, DST-safe time, design tokens |
| 18 | [18-runtime.md](18-runtime.md) | CLI flags & env catalog, PG role hardening, Docker Compose network isolation, verification harness & load-test spec |
| — | [openapi.yaml](openapi.yaml) | Complete machine-checked HTTP API contract (OpenAPI 3.1.0, all 77 routes) |
| — | [repo-layout.md](repo-layout.md) | Folder and file structure, enforced package dependency rules, naming conventions, `Makefile` commands |
| — | [setup.md](setup.md) | Site decisions, accounts & secret files, exact pinned toolchain, pilot data & onboarding housekeeping |
| — | [sources.md](sources.md) | Primary South African operating, legal, clinical, standards and open-source evidence |

## Checklist traceability

| Requirement | Where |
| --- | --- |
| 1 Understand the current situation | [01-context.md](01-context.md) (§Current situation, §Baseline); [13-flows.md](13-flows.md) (§Today versus with CaseBaton) |
| 2 Draw the system boundary | [01-context.md](01-context.md) (§System boundary, §Releases); [05-architecture.md](05-architecture.md) |
| 3 Specify required behaviour | [02-use-cases.md](02-use-cases.md) (24 use cases with examples), [13-flows.md](13-flows.md), [../requirements.md](../requirements.md) |
| 4 Measurable quality requirements | [03-quality.md](03-quality.md) (load model, latency, availability, WCAG, RPO/RTO, limits, locale) |
| 5 Constraints and conflict resolution | [01-context.md](01-context.md) (§Constraints, §Resolving conflicts) |
| 6 Compare ways to solve the problem | [04-feasibility.md](04-feasibility.md) (§Options, §Unit economics, §Evaluation method) |
| 7 Test the riskiest assumption | [04-feasibility.md](04-feasibility.md) (§Site qualification spikes S1–S5); [11-operations.md](11-operations.md) (§Design checks) |
| 8 Plan the first usable increment | [04-feasibility.md](04-feasibility.md) (§First usable increment, §Delivery slices) |
| 9 Choose the architecture | [05-architecture.md](05-architecture.md) (§Components, §Decision records ADR-1..15); [16-web.md](16-web.md) |
| 10 Design the data | [06-data.md](06-data.md), `db/migrations/001–024`, `db/grant_runtime.sql`, `db/tests/*.sql` |
| 11 Design rules and algorithms | [07-rules.md](07-rules.md), [12-events.md](12-events.md), [14-domain.md](14-domain.md), [15-jobs.md](15-jobs.md) |
| 12 Define the interfaces | [08-interfaces.md](08-interfaces.md), [openapi.yaml](openapi.yaml), [12-events.md](12-events.md), [16-web.md](16-web.md), [../api/README.md](../api/README.md) |
| 13 Design the user interaction | [09-interaction.md](09-interaction.md), [17-frontend.md](17-frontend.md) |
| 14 Security and privacy | [10-security.md](10-security.md), [16-web.md](16-web.md) (§Middleware) |
| 15 Technology and operating environment | [05-architecture.md](05-architecture.md) (§Technology, §Operating environment); [18-runtime.md](18-runtime.md) |
| 16 Failure and recovery | [11-operations.md](11-operations.md), [07-rules.md](07-rules.md) (§Readback, §Interrupted operations), [15-jobs.md](15-jobs.md), [18-runtime.md](18-runtime.md) |

## Branching

- `main` is the protected integration branch; `.github/workflows/test.yml` runs `make setup && make test` on Ubuntu 26.04 on every pull request and push to `main`.
- Feature, fix, and documentation work happens on short-lived branches (`feat/<topic>`, `fix/<topic>`, `docs/<topic>`) merged via reviewed pull request ([../../CONTRIBUTING.md](../../CONTRIBUTING.md)).

## Glossary

Full definitions bound to exact SQL tables live in [../glossary.md](../glossary.md). Key terms:

- **Facility**: one hospital site; the tenant, identity, policy and PostgreSQL RLS boundary.
- **Operative case**: one planned procedure and side for one patient (e.g., left cataract); stable across rescheduling.
- **Booking & observation**: one hospital appointment identity and its immutable dated snapshots; a booking ID can change when surgery moves.
- **Opening**: genuinely free, staffed theatre time confirmed by the theatre lead against a verified release, with a cutoff.
- **Claim**: a PostgreSQL-enforced lock on one person (`UNIQUE`) and exclusive room/surgeon intervals (`btree_gist EXCLUDE`).
- **Move & readback**: an accepted booking change (`prepared` → `submitted` → reconciled) whose claims persist across ambiguity until both ends are verified from the hospital record.
- **Booking journal & recovery generation**: write-once markers stored outside PostgreSQL rollback boundaries, paired with an integer generation counter that fences effects after a database restore.

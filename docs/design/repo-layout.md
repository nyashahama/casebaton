# Repository layout

One Go module (`github.com/nyashahama/casebaton`) for the backend and migrator, embedded
PostgreSQL 18 migrations under `db/`, two embedded React 19 browser apps (`workspace/` and
`staffweb/`), a standalone Preact marketing site (`site/`), single-host Docker deployment
(`deploy/`), and zero-bloat stdlib Python verification scripts (`tools/`).

```text
elective-theatre/
├── README.md                      project overview, quickstart & repository map
├── DEVELOPMENT.md                 clean checkout, checks, rehearsal & pinned toolchain
├── CONTRIBUTING.md                PR workflow, Go/SQL conventions, adding routes & migrations
├── Makefile                       all build, local DB, rehearsal, handbook & test targets
├── go.mod / go.sum                Go 1.26.11; 3 direct deps (pgx/v5, go-oidc/v3, oauth2)
├── .node-version                  24.15.0
├── .python-version                3.14.4
├── requirements-dev.txt           hash-locked Markdown==3.10.2 for handbook rendering
├── .github/workflows/test.yml     CI on Ubuntu 26.04 running make setup && make test
│
├── cmd/
│   ├── casebaton-migrate/         main.go, provision.go, main_test.go
│   └── casebaton-staff/           main.go, facility.go, mail.go, *_test.go
│
├── internal/
│   ├── migrate/                   migrate.go, migrate_test.go (hash-checked SQL runner)
│   └── staff/                     routes.go, server.go, session.go, facility_login.go,
│       │                          command_receipt.go, doc.go, boundaries_test.go,
│       │                          queries_test.go, http_contract_test.go, *_test.go
│       ├── core/                  access.go, audit.go, command.go, format.go, page.go, request.go
│       ├── outbox/                email.go (queue, work notices, SMTPMailer, DirectoryMailer)
│       ├── admin/                 administration.go, duty.go, workspace_directory.go
│       ├── sources/               import_http.go, import_input.go, import_worker.go,
│       │                          intake*.go, outcome_source.go, source_directory.go, source_review.go
│       ├── cases/                 assigned_tasks.go, clinical_list_review.go, funding_*.go,
│       │                          opening_funding.go, readiness_evidence.go, release_follow_up.go
│       ├── offers/                booking_journal.go, booking_move.go, case_export.go,
│       │                          move_*.go, offer_*.go, opening*.go, operations_queue.go,
│       │                          patient_contact*.go, priority_departure.go, recovery*.go,
│       │                          reserve_permission.go
│       └── outcomes/              case_outcomes.go, finance_*.go, outcome_reads.go,
│                                  register_outcomes.go, report_cohorts.go,
│                                  session_reporting*.go, slot_outcomes.go
│
├── db/
│   ├── README.md                  schema walkthrough and runtime connection guide
│   ├── embed.go                   go:embed migrations/*.sql and provision_site.sql
│   ├── migrations/                001_facilities_and_lists.sql … 025_close_opening_work.sql
│   ├── grant_runtime.sql          verified unprivileged runtime role grants
│   ├── provision_site.sql         atomic facility provisioning SQL
│   ├── set_site_controls.sql      optimistic-locked signed switch promotion / pause
│   ├── example_site.json          template site profile (synthetic)
│   ├── rehearsal*.sql             local rehearsal seed & role bundles
│   └── tests/                     fixture.sql + 6 SQL invariant suites
│
├── workspace/                     React 19 role workspaces (9 roles, demo & live → dist/workspace)
├── staffweb/                      React 19 + TanStack Router /staff UI + embed.go (go:embed dist)
├── site/                          Preact 11 prerendered marketing site (12 static HTML routes)
├── deploy/                        Dockerfile, compose.yaml, Caddyfile, env.example, *.sh
├── docs/
│   ├── README.md                  documentation index
│   ├── overview.md                one-minute executive overview
│   ├── requirements.md            FR-01..FR-18 functional requirements & acceptance checks
│   ├── facility-setup.md          single-facility provisioning, OIDC, SMTP & Compose guide
│   ├── glossary.md                domain terms mapped to PostgreSQL tables
│   ├── handbook.html              generated single-file offline HTML handbook (make handbook)
│   ├── design/                    Design v2.0 (README.md, 01–18, openapi.yaml, repo-layout, setup, sources)
│   ├── api/                       workflow API guides (README.md + 9 domain pages)
│   └── diagrams/                  9 Graphviz .dot sources + compiled .svg outputs
│
└── tools/                         check_toolchain.py, dev_db.py, check_schema.py,
                                   schema_races.py, check_claims.py, check_protocol.py,
                                   check_staff.py, staff_rehearsal.py, check_docs.py,
                                   render_handbook.py, handbook.css, handbook.js
```

## Dependency direction (enforced by `TestPackageBoundaries`)

```text
core ◀── outbox ◀── admin
  ▲
  ├── sources ◀───────────────┐
  ├── cases ◀── offers ◀── outcomes
  └────────── internal/staff (wires all routes) ◀── cmd/casebaton-staff
```

- `core` imports no other `internal/staff/*` package.
- No workflow package may import `internal/staff`.
- Every SQL statement in `internal/staff` must be statically extractable (zero entries in
  `dynamicQueries`) and prepare cleanly against the migrated schema (`TestQueriesMatchSchema`).

## Naming and coding conventions

- **Go:** formatted with `gofmt`, explicit errors via `core.Problem(status, "snake_case_code")`,
  `r.Context()` passed to every DB call, zero patient data or request bodies in logs.
- **SQL:** lower `snake_case`, leading `facility_id` on every tenant primary/foreign key,
  forward-only `NNN_lowercase_name.sql` migrations, `SECURITY DEFINER` functions pin
  `SET search_path = pg_catalog, casebaton, pg_temp` and `REVOKE ... FROM PUBLIC`.
- **API JSON:** `camelCase` field names, RFC 3339 timestamps with explicit offsets, opaque
  `*Ref` pointers, quoted integer `ETag` / `If-Match`.
- **TypeScript:** strict mode, zero browser storage for live patient records, facility
  wall-clock times converted via `zonedInstant()`.

## Commands (`Makefile`)

```text
make setup               verify native tools; install hash-locked Python, Go & npm deps
make build               build staffweb, live workspace, bin/casebaton-migrate & bin/casebaton-staff
make run / stop          start or stop checkout-local Unix-socket PG 18 & apply migrations
make sql / app-sql       open psql as schema owner or restricted casebaton_app role
make staff               serve local rehearsal at http://127.0.0.1:8090/
make staff-accounts      print generated rehearsal passwords
make staff-samples       write the next 3 numbered CSV/manifest sample list sets
make test                run full suite (vet, JS, Go, schema, races, restore, claims, protocol, docs)
make test-go             Go tests + staff API workflows on disposable PG 18 clusters
make test-api            prove all 77 routes over loopback HTTP (2xx + signed-out 401)
make test-docs           verify API index, OpenAPI 3.1 contract, links, SVGs & handbook.html
make test-staff-browser  run Chromium E2E suite (OIDC, workspace live, lost-reply receipt recovery)
make handbook            recompile 9 Graphviz SVGs and regenerate docs/handbook.html
make workspace           run standalone fictional demo workspace on port 5180
```

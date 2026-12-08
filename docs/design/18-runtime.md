# 18 Runtime, CLI, packaging, verification and load testing

This chapter fixes every flag, environment variable, database privilege guard, container
isolation boundary, operator CLI runbook, automated check and load-test specification for
running CaseBaton in production and CI.

## 1. CLI flags and environment variable catalog

### `bin/casebaton-staff` (`cmd/casebaton-staff/`)

| Flag / Env var | Mode | Required | Default | Secret | Validation & notes |
| --- | --- | --- | --- | --- | --- |
| `-facility <uuid>` | Facility | Yes (prod) | `""` (rehearsal) | No | Provisioned facility UUID; selects OIDC mode vs local rehearsal |
| `-listen <ip:port>` | Both | No | `127.0.0.1:8090` | No | **Must** be a loopback IP (`net.ParseIP(host).IsLoopback()`) |
| `-booking-journal <abs-path>` | Facility (opt. rehearsal) | Yes (facility) | `""` | No | Absolute path, mode `0700`, valid `generation` (`>= 1`) |
| `-accounts <path>` | Rehearsal only | Yes (rehearsal) | `""` | Yes | Mode `0600` JSON map (`clerk` & `liaison` required); forbidden in facility mode |
| `-mail-dir <path>` | Rehearsal / dev | No | `""` | No | Mode `0700` dir for `.eml` output; mutually exclusive with `CASEBATON_SMTP_ADDR` |
| `PGHOST`, `PGPORT`, `PGDATABASE`, `PGUSER` | Both | Yes (facility) | libpq env | No | `PGSERVICE` forbidden; facility mode rejects `casebaton_rehearsal`, fallbacks, and TCP without `PGSSLMODE=verify-full` + CA |
| `PGPASSFILE` / `PGPASSWORD` | Both | If PG auth requires | — | Yes | Mode `0600` `.pgpass` mounted at `/run/secrets/app_pgpass` in Compose |
| `CASEBATON_PUBLIC_ORIGIN` | Facility | Yes | — | No | Strict `https://host` origin (no path/query/fragment); drives `Host` check, HSTS, OIDC callback & email links |
| `CASEBATON_OIDC_ISSUER` | Facility | Yes | — | No | Strict HTTPS issuer URL; discovery, token & JWKS endpoints must all be HTTPS |
| `CASEBATON_OIDC_CLIENT_ID` | Facility | Yes | — | No | Confidential client registered at hospital IdP |
| `CASEBATON_OIDC_CLIENT_SECRET_FILE` | Facility | Yes | — | Yes | Regular file, owner-only (`perm & 0077 == 0`), `<= 16 KiB` |
| `CASEBATON_OIDC_REQUIRED_ACR` | Facility | Yes | — | No | Exact MFA `acr` claim required on ID token |
| `CASEBATON_SMTP_ADDR` | Both | No | `""` (outbox waits) | No | `host:port`; `465` implicit TLS ≥ 1.2, other ports require STARTTLS |
| `CASEBATON_SMTP_USERNAME` | Both | If SMTP auth | `""` | No | Optional SMTP `PlainAuth` login |
| `CASEBATON_SMTP_PASSWORD_FILE` | Both | If SMTP user set | `""` | Yes | Regular file, owner-only (`perm & 0077 == 0`), `<= 4 KiB` |
| `CASEBATON_MAIL_FROM` | Both | If SMTP set | `CaseBaton <no-reply@casebaton.invalid>` | No | Valid RFC 5322 address (`net/mail.ParseAddress`) on SPF/DKIM/DMARC domain |

### `bin/casebaton-migrate` (`cmd/casebaton-migrate/`)

Exit codes: `0` on success, `1` on error. Subcommands:

| Command | Env required | Behaviour |
| --- | --- | --- |
| `casebaton-migrate --version` | *(none)* | Prints `casebaton-migrate <git-rev[-dirty]> <go-version>` |
| `casebaton-migrate up` | `PGHOST`, `PGPORT`, `PGUSER`, `PGDATABASE` (no `PGSERVICE`) | Acquires advisory lock `0x434153454241544f`, validates SHA-256 checksums of applied ledger rows in `public.schema_migrations`, applies pending embedded SQL (`001`–`024`) in one tx |
| `casebaton-migrate provision <PROFILE.json \| ->` | Same | Decodes strict `site.json` (≤ 1 MiB, valid IANA timezone, HTTPS issuer), runs embedded `db/provision_site.sql` atomically (idempotent; preserves subsequent revocations & switches) |

### Operator SQL runbooks (run as `casebaton_owner`)

- **Reapply runtime grants (after every schema upgrade):**
  `psql -X -v ON_ERROR_STOP=1 -v runtime_role=casebaton_app -f db/grant_runtime.sql`
- **Promote shadow (`R0`) → supervised (`R1`) or pause any switch:**
  `psql -X -v ON_ERROR_STOP=1 -v facility_id="$FACILITY_ID" -v approver_id="$APPROVER_ID" -v expected_changed_at="$CONTROL_CHANGED_AT" -v policy_revision="$POLICY_REVISION" -v approval_ref="$APPROVAL_REF" -v imports=true -v offers=true -v booking=true -v contact=true -v exports=false -f db/set_site_controls.sql`

## 2. PostgreSQL connection pooling and startup privilege checks

- **Connection security:** in Docker Compose (`deploy/`), PostgreSQL runs with
  `network_mode: none` and `--auth-local=scram-sha-256 --auth-host=reject`, reachable ONLY
  through the shared Unix socket volume `/run/postgresql`. Over TCP (e.g., managed PG 18),
  `facilityDatabaseConfig()` rejects any connection lacking TLS `verify-full` + verified
  `ServerName`.
- **Startup least-privilege proof (`facilityCode()`, `cmd/casebaton-staff/facility.go`):**
  before serving any traffic, `casebaton-staff` verifies inside a read-only transaction that:
  1. The configured `facility` UUID and `site_control` exist, with at least one active
     staff principal matching `CASEBATON_OIDC_ISSUER`.
  2. `current_user` is NOT a member of any superuser, `BYPASSRLS`, `CREATEROLE`,
     `pg_read_all_data` or `pg_write_all_data` role.
  3. `current_user` lacks `CREATE` on schema `casebaton` and lacks `INSERT` on `casebaton.staff_grant`.
- **Pool sizing (single facility):** `database/sql` + `pgx/v5/stdlib` defaults comfortably
  cover 30 concurrent staff sessions + 3 background worker goroutines well under PG 18's
  default `max_connections = 100` (recommended production tuning when needed: `MaxOpenConns = 25`,
  `MaxIdleConns = 5`, `ConnMaxLifetime = 30m`). Every request transaction resets `app.facility`
  automatically on `COMMIT` / `ROLLBACK` (`set_config(..., true)`).

## 3. Single-facility Docker Compose packaging and network isolation (`deploy/`)

![Single-facility Docker Compose network isolation topology.](../diagrams/deployment.svg "PostgreSQL and the setup container run with network_mode: none and communicate only over a private Unix socket. casebaton-staff runs as a distroless non-root container sharing Caddy's loopback network namespace.")

- **4-stage `deploy/Dockerfile`:**
  1. `web` (`node:24-bookworm-slim`): `npm ci --ignore-scripts` & Vite build of `staffweb` + live `workspace`.
  2. `go` (`golang:1.26.11-bookworm`, `CGO_ENABLED=0`, `GOTOOLCHAIN=local`): builds static `casebaton-migrate` and `casebaton-staff` (`-tags staffui`).
  3. `setup` (`postgres:18-bookworm`): bundles `casebaton-migrate`, `grant_runtime.sql`, `set_site_controls.sql`, and `deploy/setup.sh`.
  4. `staff` (`gcr.io/distroless/static-debian12`): single static Go binary, zero shell or package manager.
- **Host user & secret isolation (`deploy/make-secrets.sh`, `compose.yaml`):**
  - `postgres`, `setup` and `staff` run as `${CASEBATON_UID}:${CASEBATON_GID}` so `0600`
    secrets (`./secrets/*`) and `0700` data directories (`./data/postgres`, `./data/journal`)
    stay strictly owner-only.
  - `deploy/Caddyfile` handles automatic HTTPS certificate issuance/renewal, `encode zstd gzip`,
    and `reverse_proxy 127.0.0.1:8090` over `staff`'s shared `network_mode: service:caddy`.
  - **Pilot host sizing:** 2 vCPU, 4 GB RAM, encrypted SSD + separate backup/journal volume
    on independently protected storage.

## 4. Automated verification harness

| Target | Command / Tool | What it proves |
| --- | --- | --- |
| `make setup` | `tools/check_toolchain.py` + venv + Go/npm | Exact pinned toolchain versions on non-root Linux |
| `make test-go` | `tools/dev_db.py test-go` + `tools/check_staff.py` | Migration ledger tests, `TestQueriesMatchSchema` (≥ 250 prepared queries), `TestPackageBoundaries`, full Go API workflow suite on template-cloned disposable PG 18 clusters, `set_site_controls.sql` check |
| `make test` | `Makefile` (also `.github/workflows/test.yml`) | `build`, `go vet -tags staffui`, `staffweb` & `workspace` unit tests, `test-go`, `check_schema.py` (6 SQL suites + `schema_races.py` + `pg_dump`/`pg_restore` SHA-256 parity), `check_claims.py`, `check_protocol.py`, `test-docs` |
| `make test-docs` | `tools/check_docs.py` + `tools/render_handbook.py --check` | 100% 1:1 route parity of `docs/api/README.md` and `docs/design/openapi.yaml` against `internal/staff/{routes,server}.go`, OpenAPI 3.1 `$ref` & unused-component checks, local link/anchor checks, 9 Graphviz SVG & `docs/handbook.html` byte-exact verification |
| `make test-api` | `tools/check_staff.py --contracts` | Every one of the 77 `/v1` routes returns 2xx in HTTP tests AND rejects signed-out calls with `401` + `Cache-Control: no-store` on the running binary |
| `make test-staff-browser` | `tools/check_staff.py --browser` | Real Chromium E2E across `staffweb/test/facility-login.mjs`, `workspace/test/live.mjs`, and `staffweb/test/rehearsal.mjs` (1280/1440 px & 390 px) |
| `npm --prefix site run build` | `site/scripts/check.ts` | Marketing site schema-state sync (`offer` & `booking_move` CHECKs) and 60 KB / 20 KB gzipped JS budgets |

## 5. Load-test specification (pre-live Slice 2/3 & 100-site design point)

Run in staging against synthetic seeded data before Slice 3 live moves (V11 acceptance):

- **Pilot workload profile (15 min sustained, 30 concurrent staff sessions):**
  - 60% reads: `GET /worklist`, `GET /workspace`, `GET /tasks`, `GET /cases/{id}`, `GET /openings/{id}/candidates`, `GET /moves`
  - 30% interactive writes: `POST /cases/{id}/evidence`, `POST /tasks/{id}/actions`, `POST /openings/{id}/offers`, `POST /offers/{id}/responses`, `POST /moves/{id}/reconciliations` (including intentional `412` stale-version and `409` claim-contention races)
  - 10% background ingestion: 60-row full-session CSV uploads (`POST /imports`) concurrent with active worklist reads and 1 s offer-expiry sweeps.
- **Hard pass thresholds (from `03-quality.md`):**
  - `http_req_failed` (5xx) `= 0`
  - Worklist & interactive local commands: `p(95) <= 300 ms` server time (`<= 2.0 s` browser end-to-end on pilot network)
  - 60-row CSV upload to `published`: `p(95) <= 5 s`
  - Zero cross-facility / cross-practice leakage, zero overlapping enforcing claims, zero lost receipts.

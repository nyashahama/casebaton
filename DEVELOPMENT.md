# Development

Run CaseBaton locally from a clean checkout on Linux (non-root account). Run `make help` for all targets.

## Prerequisites

- **Go** (version in `go.mod` or newer)
- **Node 20+ and npm** (for `workspace/`)
- **PostgreSQL 18.6+** server and client binaries with `btree_gist` (set `THEATRE_PG_BIN` if not on `PATH`)
- **Python 3.10+** with `venv` (for disposable local PostgreSQL clusters and OpenAPI response validation)
- **Chrome or Chromium** (only for `make test-staff-browser`; set `CHROME_BIN` if not on `PATH`)

## Quickstart

```sh
make setup    # check tools, create .venv, download Go/npm deps
make build    # build workspace UI and bin/casebaton-migrate + bin/casebaton-staff
make run      # start checkout-local PostgreSQL and apply migrations
make test     # run API contract, vet, Go, workspace, schema and protocol checks
```

Use `make sql` to open `psql` as the schema owner or `make app-sql` as the restricted `casebaton_app` runtime role. Run `make stop` to shut down the checkout’s local PostgreSQL cluster (state lives in `.casebaton/`).

## Local staff rehearsal

```sh
make staff             # serves http://127.0.0.1:8090/ (set STAFF_PORT to override)
make staff-accounts    # run in a second terminal to print the 10 rehearsal logins
make staff-samples     # write the next three sample list revisions under .casebaton/staff-lists/
```

Queued staff emails are written as `.eml` files under `.casebaton/mail/`. To run the standalone demo workspace without a backend, run `make workspace` (port `5180`).

## Verification targets

| Target | What it runs |
| --- | --- |
| `make test-go` | Go unit and integration tests, SQL query schema check (`TestQueriesMatchSchema`), and package boundary check (`TestPackageBoundaries`) |
| `make test-api` | Generated TypeScript API types check, OpenAPI 3.1 structure & route parity against `api/openapi.yaml`, live loopback response validation, and signed-out `401` checks |
| `make test` | `test-api`, `make vet`, workspace unit tests, `dev_db.py test-go`, schema/RLS/race/restore checks, claim and booking-protocol checks |
| `make lint` | `golangci-lint` across all Go packages |
| `make test-staff-browser` | Desk demo checks, OIDC facility login test, and full 10-role live E2E workflow in Chrome |
| `make test-backup-restore` | Encrypted logical and PITR WAL restore drill using Restic 0.18+ |

Go tests that require a database skip themselves under plain `go test ./...`; use `make test-go` or `make test`.

## Updating the OpenAPI contract

When an API wire format changes, update [api/openapi.yaml](api/openapi.yaml) and regenerate the workspace client declarations:

```sh
npm --prefix workspace run generate:api
make test-api
```

## Architecture notes

- One Go binary (`cmd/casebaton-staff`) embeds the compiled `workspace/` bundle (`workspace/embed.go`) and serves `/v1/*` on the same origin alongside three background workers (import processing, offer expiry, email outbox).
- Every `/v1` handler runs inside one facility-scoped PostgreSQL transaction (`core.BeginFacility`, `app.facility` + forced RLS) and writes its domain change, `command_receipt`, and `audit_event` in the same commit.
- Package boundaries in `internal/staff/` are documented in [internal/staff/doc.go](internal/staff/doc.go) and checked by `TestPackageBoundaries`.
- Schema design and runtime role setup are covered in [db/README.md](db/README.md) and [docs/facility-setup.md](docs/facility-setup.md).

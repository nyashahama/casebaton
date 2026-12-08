# CaseBaton

CaseBaton helps a private hospital fill a theatre slot that has just come free with a patient who is ready to take it, and get the change right in the hospital's own booking system.

When a booking for Wednesday is released, CaseBaton gives the displaced patient a follow-up owner, checks that the theatre time is really staffed and finds an opted-in patient whose clinical, anaesthesia, resource and funding checks cover the new date. It makes one expiring offer. A named hospital booker changes the booking, and CaseBaton protects both slots until both ends have been read back from the hospital record. The register and ledger then show whether an extra operation actually happened.

The first release covers adult elective cataract surgery at one South African private facility. The hospital stays the booking authority. All data in this repository is synthetic.

## Quick start

You need Linux, Go, Node, PostgreSQL 18 and Python 3. `make setup` checks the supported versions and says what is missing. [Tool versions](DEVELOPMENT.md#tools-for-this-revision)

```sh
make setup     # install pinned dependencies
make staff     # build, start a local database and serve http://127.0.0.1:8090/
make test      # run every check on disposable databases (about two minutes)
```

`make staff-accounts` prints the rehearsal sign-ins, and `make help` lists every target. To call the API directly, follow [Try it locally](docs/api/README.md#try-it-locally).

## How it fits together

```
browser ── workspace/ (React) ─► casebaton-staff (Go) ──► PostgreSQL
                                   │  staff API, list-import worker,
                                   │  offer-expiry worker, outbox email worker
                                   └► booking journal on independent storage
casebaton-migrate (Go) ── applies db/migrations and provisions a facility
```

- **One Go binary per facility** serves the staff API, the background workers and the built browser app on one origin.
- **PostgreSQL enforces the hard rules.** Row security scopes every facility table, and constraints stop two moves from claiming the same patient, room or surgeon time. Each command's write, receipt and audit event commit in one transaction.
- **Every command is idempotent and versioned.** A lost reply can be recovered by its key, and a stale write is refused rather than merged.
- **The hospital record wins.** CaseBaton never assumes a booking changed. Staff confirm it by reading both ends of the move back from the hospital.

[Design v2.0 index](docs/design/README.md) · [System architecture](docs/design/05-architecture.md) · [Architecture decisions](docs/design/05-architecture.md#decision-records)

## Repository map

| Path | What it holds |
| --- | --- |
| `cmd/casebaton-staff/` | Staff server entry point: flags, sign-in setup and workers |
| `cmd/casebaton-migrate/` | Migration and facility provisioning command |
| `internal/staff/` | Staff server: routes, sessions, sign-in and the API tests. Start with its [package overview](internal/staff/doc.go) and `routes.go` |
| `internal/staff/*/` | One package per boundary: `core` (endpoint plumbing), `admin`, `outbox`, `sources`, `cases`, `offers` and `outcomes` |
| `internal/migrate/` | Migration runner with a hash-checked ledger |
| `db/` | SQL migrations, runtime grants, provisioning scripts and SQL tests. [Database guide](db/README.md) |
| `workspace/` | React role workspaces served at `/`, one per staff role, built into the Go binary |
| `staffweb/` | The earlier upload and funding screens served at `/staff`, and the Go embed of both browser builds |
| `site/` | Static marketing site. [Site guide](site/README.md) |
| `tools/` | Python scripts for the local database, checks and handbook |
| `docs/` | Design, API reference, operations and the generated handbook |
| `.github/workflows/` | CI: `make setup`, `make test` and the Chrome workflow suite on the reference platform for every pull request |

## Documentation

| If you want to… | Read |
| --- | --- |
| Understand the problem and the design | [Overview](docs/overview.md), [Design v2.0 index](docs/design/README.md), then the [booking protocol](docs/design/07-rules.md) |
| Build a client against the API | [Staff API](docs/api/README.md) and [OpenAPI 3.1 contract](docs/design/openapi.yaml) |
| Change the code or schema | [Developer workflow](DEVELOPMENT.md), [Contributing](CONTRIBUTING.md) and the [database guide](db/README.md) |
| Run it at a hospital | [Facility setup](docs/facility-setup.md), [site setup checklist](docs/design/setup.md) and [operations](docs/design/11-operations.md) |
| Look up a term | [Glossary](docs/glossary.md) |

The [documentation index](docs/README.md) lists every page. [docs/handbook.html](docs/handbook.html) is the same material as one offline page with diagrams. On GitHub, choose **Download raw file** and open it in a browser.

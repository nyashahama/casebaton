# Run CaseBaton from a clean checkout

Check out the commit you want to review. Four commands take you from that revision to a running PostgreSQL database and a tested migration binary. `make help` lists every target. Use a non-root Linux account with the tools listed below.

```sh
make setup
make build
make run
make test
```

`make setup` checks the native tools, creates `.venv`, installs the hash-locked handbook and contract packages and verifies the Go modules. The first setup needs access to the package archives. `make build` embeds the SQL migrations and Git revision in `bin/casebaton-migrate`. Run `bin/casebaton-migrate --version` to check the revision and compiler. A locally edited checkout adds `-dirty` to the revision.

`make run` starts this checkout’s database, applies all pending migrations as a non-superuser owner and provisions the application grants. Use `make sql` to inspect the schema as its owner, or `make app-sql` to exercise a command as the restricted service. These commands in `make sql` show the installed versions and tables.

```sql
SELECT version, name FROM public.schema_migrations ORDER BY version;
\dt casebaton.*
\d casebaton.work_task
\q
```

Run `make stop` when finished. The next `make run` reopens the same data. Each worktree has its own private Unix socket and stores data and logs under `.casebaton/`. Stop the database before moving the worktree. Use synthetic data here.

## What the checks cover

`make test` runs every check below on disposable PostgreSQL clusters and leaves your checkout's database alone. Run a narrower target while you work, then run `make test` before you open a pull request.

| Target | What it proves |
| --- | --- |
| `make test-go` | Go unit and integration tests, including the staff API workflows against a prepared rehearsal database, every staff query prepared against the migrated schema, and the import direction between the staff packages |
| `make test-docs` | The API index and OpenAPI 3.1 contract match all registered routes, every local link and anchor resolves, all nine diagrams match their `.dot` sources, and `docs/handbook.html` is current |
| `make test-api` | Check the generated TypeScript types, compare the registered routes to OpenAPI, validate observed response statuses, media types and schemas over loopback HTTP, and check the signed-out response for each route |
| `make test-staff-browser` | All ten roles complete the staff workflows in Chrome. A lost save reply is recovered through its receipt and a revoked grant hides the saved reference. |
| `make test-backup-restore` | Restore an encrypted logical backup and a physical backup plus WAL to fresh local clusters. Verify booking and contact reconciliation. Requires Restic 0.18 or newer. |
| `make test` | Go vet, the staffweb unit tests, `test-go`, the schema and role checks, two-client races, a dump and restore, the claim and protocol models and `test-docs` |

Go tests that need a database skip themselves when run with plain `go test ./...`. Use the make targets, which create the clusters and set the variables those tests need.

The make targets call small Python scripts in `tools/` because the checks need things Go tests do not provide: a private PostgreSQL server per run, databases copied from a prepared template, the rehearsal's sign-ins and sample lists, a running staff binary and a browser. The scripts use Python-Markdown for the handbook and PyYAML and jsonschema for the OpenAPI 3.1 contract. The checks themselves stay in Go and SQL beside the code they prove.

Edit `docs/design/openapi.yaml` when a wire format changes. Run
`npm --prefix workspace run generate:api` to refresh the workspace declarations,
then `make test-api` to check them against the staff handlers. The generator has its
own locked development dependencies because its compiler version differs from the
workspace compiler. The application ships the compiled client.

Every pull request runs `make setup`, `make test` and `make test-staff-browser` in GitHub Actions, inside Ubuntu 26.04 with the versions below. The workflow is `.github/workflows/test.yml`.

## Run the staff rehearsal

Run `make setup` and `make staff`. Open `http://127.0.0.1:8090/`. In a second terminal run `make staff-accounts` for the passwords. Sign in as `clerk`. This local sign-in works only on a loopback address against the separate `casebaton_rehearsal` database. A hospital deployment needs its approved identity provider and MFA. To select a different local port, run `make staff STAFF_PORT=8091`.

The rehearsal uses ten accounts across nine workspaces. The supervisor shares the manager workspace. The accounts are `clerk`, `liaison`, `booker`, `supervisor`, `manager`, `surgeon`, `anaesthetist`, `pharmacy`, `finance` and `admin`. Staff email, such as an invitation sent from **Members**, is written to `.casebaton/mail/` as `.eml` files instead of being sent.

Open `/staff` to rehearse the earlier upload and funding screens below.

1. As **clerk**, open **Upload list**. Choose both files from `.casebaton/staff-lists/revision-7/` and submit. Open the worklist to see revision 7 and its open funding task.
2. In a private window or a second browser profile, sign in as **liaison**. Open **W1**. Check that the provider is **DR4**. Enter issuer `SCHEME1`, source reference `APP-91` and the current time with its UTC offset. Use the booking date on screen for both coverage dates. Leave this form open.
3. As **clerk**, upload the pair from `revision-8/`. The end time in record 2 is invalid. The upload page identifies the row, and the worklist still shows revision 7. Upload the pair from `revision-9/`. This file fixes the time and names a different surgeon.
4. As **liaison**, press **Save funding verification** on the form you left open. Choose **Review updated booking**. Check that the provider is now **DR5**. Enter the approval for that provider and save. The case now shows the date the funding covers.
5. As **clerk**, refresh **Outstanding** to see that the task has closed. Open **All tasks → W1** to see the verified outcome. The scheme reference is visible to the assigned liaison.

The files contain fictional records. Each checkout generates its own credentials and list files. Rerunning `make staff` keeps them and resumes received uploads. Use `make staff-samples` for the next three numbered files. Stop the web process with Ctrl+C, then run `make stop` to stop PostgreSQL.

Run `make test-staff-browser` to test the workspace on desktop and mobile and try a lost save reply on the earlier funding screen. It opens both accounts in Chrome, drops the reply after PostgreSQL commits and uses **Recover funding receipt** to find the saved approval. It checks for one approval, one closure and one receipt. It then revokes the liaison’s funding grant and checks that the reference disappears and the receipt request is denied. Set `CHROME_BIN` to the Chrome or Chromium executable if it is outside your path.

The workspace run follows a synthetic patient through a confirmed move, a completed operation, settlement and a revised report. Its private fixture starts a short theatre session three to four minutes after setup so the test can book before the session and report after it ends.

## Tools for this revision

The reference host is Ubuntu 26.04.1 LTS on amd64 with Git, Make and fontconfig. A different installation of the same PostgreSQL version can set `THEATRE_PG_BIN` to its binary directory. To select another Python installation, run `make setup BOOTSTRAP_PYTHON=/path/to/python3`.

On the reference distribution the native packages are `git`, `make`, `python3.14-venv`, `postgresql-18`, `postgresql-client-18`, `graphviz`, `fontconfig` and `fonts-dejavu-core`. Install the Go toolchain for your architecture and use the versions below to reproduce this release. [Go downloads](https://go.dev/dl/) · [PostgreSQL source releases](https://www.postgresql.org/ftp/source/)

| Tool | Version | Used for |
| --- | --- | --- |
| Go | 1.26.11 | Build the migrator and run Go tests. The Makefile selects the toolchain from `go.mod`. |
| Node and npm | 24.15.0 and 11.12.1 | Build the staff browser with the dependency versions in `staffweb/package-lock.json`. |
| PostgreSQL server and client | 18.6 or a later 18.x minor release with `btree_gist` | Run migrations, enforce overlapping resource claims, dump and restore a database. On the reference host, install `postgresql-18` and `postgresql-client-18`. |
| Python | 3.14.4 with `venv` and pip | Manage local databases, run the verification scripts and render the handbook. |
| Python-Markdown | 3.10.2 | Render the handbook. The wheel and its SHA-256 appear in `requirements-dev.txt`. |
| Graphviz and DejaVu Sans | 14.1.2 and 2.37 | Reproduce the nine diagrams. The reference host supplies `graphviz` and `fonts-dejavu-core`. |
| pgx | v5.10.0 | Connect Go’s `database/sql` to PostgreSQL. `go.mod` and `go.sum` record the dependency graph and hashes. |

## Where a change belongs

| Path | Who owns the change |
| --- | --- |
| `cmd/casebaton-migrate/`, `internal/migrate/`, `db/embed.go` | The release maintainer owns the command, embedded migration set and migration ledger. |
| `cmd/casebaton-staff/`, `internal/staff/` (server, routes, sign-in), `internal/staff/core/`, `staffweb/`, `workspace/` | The staff workflow maintainer owns the server, the endpoint plumbing, the workers and the browser screens. |
| `internal/staff/admin/`, `sources/`, `cases/`, `offers/`, `outcomes/`, `outbox/` | The maintainer of the matching domain below owns each package's endpoints, as for its tables. |
| `db/migrations/`, `db/grant_runtime.sql` | The domain maintainer owns each table’s writes. Access and site policy owns staff grants. Hospital observations owns published lists. Cases and readiness owns tasks and evidence. Offers and moves owns patient and resource claims. Outcomes owns the register and ledger. Audit and delivery owns receipts, audit and work dispatch. The database guide maps these to files. |
| `db/tests/`, `tools/schema_races.py` | The maintainer changing a rule owns the example that proves it. Shared fixtures contain synthetic records. |
| `Makefile`, `tools/dev_db.py`, `tools/check_schema.py` | The development tooling maintainer owns the build, checkout-local database and disposable test clusters. |
| `docs/`, `tools/render_handbook.py`, `tools/check_docs.py` | Edit the chapter or diagram source with the domain it describes, in the same pull request as the change. Run `make handbook` to regenerate `docs/handbook.html` and the diagrams. |

Each API route is one function that receives the request, a facility-scoped transaction and the signed-in actor. It checks current grants, does its reads and writes in that transaction and returns a reply that is sent only after commit. Commands save their result, receipt and audit event in the same transaction. The package overview in `internal/staff/doc.go` lists the packages, walks through a request and gives the direction imports may run, and `internal/staff/routes.go` lists every route by workflow. A package that needs another package's records uses its read model or asks that package to make the change. Keep transport and browser code outside the domain writes. [Module boundaries](docs/design/05-architecture.md#components) · [Database guide](db/README.md)

## Branches, review and migrations

Branching, review, code conventions, migrations and the steps for adding an API route are in the [contributing guide](CONTRIBUTING.md).

## Configuration and credentials

| Environment | Connection and data |
| --- | --- |
| Local | `make run` supplies the checkout’s connection settings. The server listens only on its private Unix socket. No hospital credentials are needed. |
| Tests | `make test` creates disposable clusters with synthetic records. It runs Go vet and tests, schema and role checks, two-client races, a dump and restore, the protocol checks and the handbook consistency check. |
| Staging | Inject the staging host, database, certificate and identities from the staging secret store. Rehearse the release against synthetic or site-approved staging data. |
| Production | Promote the reviewed binary. Use the facility’s production database, certificate, separate identities and secret store. Use the site’s approved backup and recovery process. |

For a hospital pilot, follow the [facility provisioning and sign-in guide](docs/facility-setup.md).

For a managed environment, the release job supplies `PGHOST`, `PGPORT`, `PGDATABASE` and `PGUSER` for the migration owner. Leave `PGSERVICE` unset. Set `PGSSLMODE=verify-full` and `PGSSLROOTCERT` for a remote connection. If a password is needed, mount it in a mode-0600 file and set `PGPASSFILE`. Run `bin/casebaton-migrate up`. Provision the application role separately and give it the grants described in the database guide. Keep real credentials, exports and dumps outside the repository.

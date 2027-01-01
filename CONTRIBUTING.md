# Contributing

Keep changes focused, add or update tests for changed behaviour, and run `make test` before opening a pull request. Set up your environment with [DEVELOPMENT.md](DEVELOPMENT.md).

## Code conventions

- **Go:** format with `gofmt`, run `make vet` / `make lint`, return explicit errors, and pass `r.Context()` to every database call. Never log request bodies, cookies, patient identifiers, or record IDs.
- **Package layout:** place handlers in the package under `internal/staff/` that owns their writes (`admin`, `sources`, `cases`, `offers`, `outcomes`, `outbox`); shared endpoint plumbing belongs in `internal/staff/core`. `TestPackageBoundaries` enforces the one-way import graph in [internal/staff/doc.go](internal/staff/doc.go).
- **SQL:** use lower `snake_case`, include `facility_id` in tenant keys and foreign keys, and keep queries statically extractable so `TestQueriesMatchSchema` can prepare them against the migrated schema.

## Adding an API route

1. Implement `func Name(r *http.Request, tx *sql.Tx, a core.Actor) (core.Reply, error)` in the owning workflow package. Check grants first (`core.RequireFacilityCommand` / `core.RequireCase`) and return `core.Problem(status, "code")` for expected failures.
2. For state-changing commands, run writes through `core.RunCommand` (handles idempotency keys, receipts, and audit events), read `If-Match` via `core.ExpectedVersion` when versioned, and register receipt recovery in [internal/staff/command_receipt.go](internal/staff/command_receipt.go).
3. Register the route in [internal/staff/routes.go](internal/staff/routes.go).
4. Add an integration test in `internal/staff/*_test.go` covering both accepted and rejected cases.
5. Update [api/openapi.yaml](api/openapi.yaml), regenerate workspace types (`npm --prefix workspace run generate:api`), and run `make test-api`.

## Schema changes

Add the next sequential forward-only file under `db/migrations/NNN_lowercase_name.sql` (never edit an applied migration). Reapply `db/grant_runtime.sql` when adding tables or functions used by `casebaton_app`. `TestQueriesMatchSchema` and `make test` will flag any broken Go queries or SQL invariants.

# Contributing

Keep each change small enough to review in one sitting, prove it with a test and update the docs in the same pull request. Set up your checkout with the [developer workflow](DEVELOPMENT.md) first.

## Branches and review

Branch from current `main`. Name the branch for one change, such as `feat/funding-worklist`, `fix/list-ordering` or `docs/recovery`. Open a pull request to `main` and give the reviewer three things: a concrete scenario, the command that proves it and any site evidence still needed.

Ask one other engineer to review before merging. A change to ownership, access, evidence history or concurrency needs a reviewer who knows the affected domain. Review a write that crosses domains with both owners. [Where a change belongs](DEVELOPMENT.md#where-a-change-belongs)

Run `make test` before you ask for review.

## Code

- Format Go with `gofmt`. Return explicit errors and pass the request context to every database call.
- Put a handler in the package for the boundary that owns its writes, and in the file for its workflow, such as `offers/offer_response.go`. The package overview in `internal/staff/doc.go` lists the packages and the direction their imports may run; `TestPackageBoundaries` fails on any other import.
- Put a helper that several packages use in `core`, in the file for its job: `request.go`, `access.go`, `command.go` or `format.go`. A helper used inside one package stays unexported there.
- Name a helper for what it does, not for the first workflow that needed it.
- Name SQL objects in lower snake case. Include the facility in tenant keys and foreign keys.
- Put short comments beside the code they explain. Say what a number counts, where an ID comes from or why a check runs there. For example: `-- Row 1 is the CSV header, so the first booking is row 2.`
- Never log a request body, cookie, patient identifier or record ID. Log the route and the error type or SQLSTATE.
- Delete code that nothing calls. There are no outside callers to stay compatible with.

## Tests

Reproduce a changed behaviour as a failing test first. Test the accepted case as well as the rejected one. Test an endpoint through the API in `internal/staff/*_test.go`, where the earlier workflows it depends on can be set up. Keep a unit test for one package beside its code, and a schema rule's test under `db/tests/`. Use synthetic records only.

Write SQL as a constant string, or as constants joined with `+`, so `TestQueriesMatchSchema` can prepare it against the schema. A query built from run-time values must be added to `dynamicQueries` in `internal/staff/queries_test.go` with the reason.

## Add an API route

1. **Write the endpoint** in the workflow's file as `func Name(r *http.Request, tx *sql.Tx, a core.Actor) (core.Reply, error)`. Check the caller's grant first, with `core.RequireFacilityCommand` for a facility grant or `core.RequireCase` for case access. Return `core.Problem(status, "code")` for an expected failure.
2. **For a command**, define its operation name as an exported constant and write through `core.RunCommand`, which handles the idempotency key, receipt and audit. Read the expected version with `core.ExpectedVersion` when the record is versioned. Add the operation to `commandReceipt` in `internal/staff/command_receipt.go` so a lost reply can be recovered.
3. **Register the route** in `internal/staff/routes.go` under its workflow heading.
4. **Prove it** with a test that gets a `2xx` through `staffHTTPTestClient`. `make test-api` fails until a test does this. The route-coverage run covers the tests that `tools/check_staff.py` runs, whose names start with `TestImport`, `TestFunding`, `TestOpening` or `TestReservePermission`.
5. **Document it** with a row in the [endpoint index](docs/api/README.md#endpoint-index), a matching operation in [openapi.yaml](docs/design/openapi.yaml) and a section on the workflow's page: the grant, the request body, the reply fields, the receipt operation and the error codes. `make test-docs` fails until both the index and the OpenAPI contract match the server.

## Change the schema

Add the next consecutive `db/migrations/NNN_lowercase_name.sql`. Use transaction-safe SQL. The runner locks the migration path, checks the stored filenames and SHA-256 hashes, then commits all pending migrations and their ledger entries together. Correct released SQL with a new file, never by editing an applied one. Keep each migration to one change a reviewer can read in one sitting; split a large change into consecutive files. `TestQueriesMatchSchema` lists every Go query a schema change breaks, with its file and line.

For a change that affects readers or existing rows, test an upgrade from the previous revision with representative data and follow the release compatibility order. Reapply `db/grant_runtime.sql` when the change adds a table or function the service uses. [Database guide](db/README.md) · [Deployment and recovery](docs/design/11-operations.md)

## Docs

Write for an engineer who has not seen the code. Lead with what the reader can do, use the terms in the [glossary](docs/glossary.md) and give a runnable example where one helps. Every Markdown page under `docs/` is a chapter of the offline handbook. Add a new page to `CHAPTERS` in `tools/render_handbook.py` and to the documentation index in `docs/README.md`, then run `make handbook` and commit the regenerated `docs/handbook.html`.

# CaseBaton workspaces

The standalone demo shows every role's workspace on one fictional working day at one facility (Friday 13 March 2026, 14:08). There is no backend: one in-browser store holds the records, so work handed on in one workspace is waiting in the next.

```
make workspace        # or: cd workspace && npm ci && npm run dev
```

Open http://127.0.0.1:5180 and choose who to sign in as. Switch people from the menu at the bottom of the sidebar. Changes last until the tab closes. **Restore Friday 14:08 records** in the same menu starts the day again.

| Role | Address | What to try |
| --- | --- | --- |
| Theatre clerk | `/clerk` | Offer Monday 08:00 to CB-024, record the answer, call K.M., resolve Wednesday's import rows |
| Theatre manager | `/manager` | Confirm Tuesday 11:15 is staffed, review an out-of-order offer, reassign overdue work, edit the handover |
| Hospital booker | `/booker` | Record the booking change for CB-018, verify both ends, reconcile CB-021's missing reply |
| Practice coordinator | `/practice` | Verify CB-031's funding, record transport and released-patient follow-ups |
| Surgeon | `/surgeon` | Attest CB-026's side, review CB-035's priority |
| Anaesthetist | `/anaesthetist` | Recheck CB-019 after its date change |
| Pharmacy and stock | `/pharmacy` | Reserve or order lenses (case references only) |
| Finance reviewer | `/finance` | Link ledger entries, raise queries, record former-slot dispositions |
| Site administrator | `/admin` | Change grants, suspend or invite members, read the audit log |

Roles see only what `docs/design/10-security.md` allows: a practice sees its own patients, a surgeon their own, pharmacy sees case references, and finance and administration can't open case records.

The type, colours, fonts, mark and icons are the marketing site's (`@site` points at `site/src`), so the product screens on the site and the workspaces are one design. The demo records live in `src/data/seed.ts`.

## Run the live workspace

From the repository root, run `make setup` and then `make staff`. Open
`http://127.0.0.1:8090/`. Run `make staff-accounts` in another terminal
to get the sandbox credentials. The Go binary serves the workspace and API
on the same origin. A configured facility starts its own sign-in flow.

The signed-in account's current grants determine which workspaces are
available. Pages use the case directory, assigned tasks and the relevant
workflow endpoints. The Go service enforces scope and validates the evidence
submitted with each command. The browser keeps live records in memory.
`make workspace` still starts the original standalone demo.

Every role works against the service: site membership, invitations and the
audit log; the duty roster and handover; departures from priority order with
a second reviewer; the finance queue and finance queries; verified intake of
sessions, cases, waiting-list checks and booking identities; the theatre
register; and reporting cohorts. Finance and register commands record the
ledger or register evidence they cite in the same form. Confirmed contact and
one-time booking instructions need the independent effect journal configured
for the site.

The sign-in page (`src/shell/SignIn.tsx`) has a state for each situation:
checking the session, the rehearsal form (including a wrong password, Caps
Lock and busy), hospital sign-in, each refused sign-in reason, signed out,
session ended, service unreachable and no workspace assigned.

Run `make test-staff-browser` to exercise sign-in, reserve permission, list
upload, and funding evidence against a disposable PostgreSQL database.
Run `node --test workspace/test/operations.test.mjs workspace/test/finance.test.mjs`
for the workspace command and response checks.

## Staff API types

The live workspace uses the method, request and response types generated from
[the staff OpenAPI contract](../docs/design/openapi.yaml). When that contract changes,
regenerate the declarations and run the workspace build from the repository root.
The generator has its own lockfile so its TypeScript peer dependency can use the
version it supports.

```sh
npm --prefix workspace/tools/openapi ci --ignore-scripts --no-audit --no-fund
npm --prefix workspace run generate:api
npm --prefix workspace run check:api
npm --prefix workspace run build
```

Theatre lists open on the first current or upcoming visible session. When every session has ended, the most recent one opens. Select another session tab to review its bookings.
Each session shows its own dated source check. The header counts lists older than 12 hours and gives the date and time of the latest check.
Today marks a handover from a previous facility date or one written before the current duty coordinator took over. Select a linked reference to review that visible case.
The facility clock appears when the workspace records have loaded.

On the clerk’s Today page, pending moves are counted only when booking work is visible. Otherwise the tile directs the clerk to the hospital booker.

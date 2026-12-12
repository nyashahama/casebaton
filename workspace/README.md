# CaseBaton workspaces

The standalone demo shows every role's workspace on one fictional working day at one facility (Friday 13 March 2026, 14:08). There is no backend: one in-browser store holds the records, so work handed on in one workspace is waiting in the next.

```
make workspace        # or: cd workspace && npm ci && npm run dev
```

Open http://127.0.0.1:5180 and choose a workspace. Switch roles from the menu at the bottom of the sidebar. Changes last until the tab closes. To start over, choose **Restore Friday 14:08 records** and confirm **Restore records**. This clears changes and drafts across all demo roles in that tab.

| Role | Address | What to try |
| --- | --- | --- |
| Theatre clerk | `/clerk` | Offer Monday 08:00 to CB-024, record the answer, call K.M., resolve Wednesday's import rows |
| Theatre manager | `/manager` | Confirm Tuesday 11:15 is staffed, review an out-of-order offer, reassign overdue work, edit the handover |
| Hospital booker | `/booker` | Record the booking change for CB-018, verify both ends, reconcile CB-021's missing reply |
| Practice coordinator | `/practice` | Verify CB-031's funding, record transport and released-patient follow-ups |
| Surgeon | `/surgeon` | Attest CB-026's side, review CB-035's priority |
| Anaesthetist | `/anaesthetist` | Recheck CB-019 after its date change |
| Pharmacy and stock | `/pharmacy` | Reserve or order lenses (case references only) |
| Finance reviewer | `/finance` | Find a ledger entry, record amounts with cents, raise queries and review former slots |
| Site administrator | `/admin` | Change grants, suspend or invite members, read the audit log |

Roles see only what `docs/design/10-security.md` allows: a practice sees its own patients, a surgeon their own, pharmacy sees case references, and finance and administration can't open case records.

The workspace shares the marketing site's type, mark and icons (`@site` points at `site/src`). Workspace styles define the light and dark surfaces, status colours and focus indicators. The demo records live in `src/data/seed.ts`.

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

Run `make test-staff-browser` to exercise the populated shift and the signed-in workflows through reporting on a disposable PostgreSQL database. On a busy machine, `STAFF_TEST_MINUTES=9 make test-staff-browser` gives the synthetic booking a longer lead time. Run `node --test workspace/test/*.test.mjs` for the workspace unit checks.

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

## Review a shift

**Today** and **Decisions** show your work, replies you are waiting for and, when available, team tasks. Contact holds stay above the queue. The tabs flag overdue work first, then work due in the next hour. The full worklist uses the same deadline colours.

In **Waiting**, select **View receipt** to check an accepted offer. The waiting time starts with the recorded response. Only a separate review deadline can make it overdue. **Refresh work** updates the staff workspace. The time of this check is separate from the age of the hospital list.

On a phone, select **Briefing** to jump to the session and handover. **Back to work** returns to the queue. Today flags a previous day's handover or a note written before the current duty coordinator took over. Select a linked case reference to open its record.

Select a count in **Session overview** to see the matching rows in **Theatre lists**. The staff service shows visible bookings and funding checks. The demo includes all six checks, held places and released time. Lists open on the first current or upcoming session, or the most recent one if all have ended. Use the arrow keys to browse dates and Enter to select a session. The header and date strip flag lists without a published version and lists last checked more than 12 hours ago.

In **Worklist**, filter by deadline, owner or blocker. Open a task, then use **Previous task** and **Next task** to review the filtered set. **Escape** returns to the selected row. If you entered a reason or chose an assignee, choose **Keep editing** or **Discard changes** before switching tasks. The address keeps the filters and task selection. Drafts stay in the form and are lost on reload.

Where case search is available, press **Ctrl+K** or **⌘K** to focus it. Enter a full reference, or use the arrow keys to pick a match. Press Enter to open the case or Escape to clear the search.

Use **Find a task** to search the worklist by case, title or owner. In patient and reserve directories, choose **Booked** or **Waiting** and filter the visible cases. Opening a case and returning keeps the list search in memory. Reloading, switching sections or signing out clears it. The URL keeps the category only.

Use the sun or moon in the header to change appearance, including on the sign-in screen. On small screens, open the menu at the top left to reach the workspace switcher.

In demo **Reports**, select **View data** for exact values and week-by-week details. Signed-in reports use the cohorts, measures and permissions supplied by the service.

In the demo, check the booking date before recording funding. Enter both coverage dates from the evidence. Changing the funding source starts a fresh review. A plan, priority decision or hospital booking reference requires an explicit entry. Cancelling a stock order discards its delivery estimate.

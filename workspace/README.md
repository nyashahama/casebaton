# CaseBaton workspaces

The demo is the desk: every role's workspace on one fictional shift at Kestrel Park Day Hospital, starting on Friday 13 March 2026 at 14:08. There is no backend. One in-browser store holds the records, so work handed on in one workspace is waiting in the next.

```
make workspace        # or: cd workspace && npm ci && npm run dev
```

Open http://127.0.0.1:5180. The desk opens on Thandi's shift as theatre clerk. Changes last until the tab closes. To start over, open **Fictional shift** at the foot of the sidebar and choose **Reset shift**. How the desk is built is in [src/desk/README.md](src/desk/README.md).

## Try the shift

On Friday afternoon a clerk has a call due at 14:30. Monday's first case has released its place. Five people are on the reserve list and one can take the opening. One other booking has no hospital reply.

1. Open **Monday 08:00**. A dotted line connects the opening to N.D.'s Wednesday place. Inspect F.H. to see why an approval for April cannot cover March, then choose **Back**.
2. Choose **Review offer for N.D.** Check the two statements for the call and record the provisional offer.
3. Choose **Accepted**. The hospital booker now owns the change. Choose **Switch to Sipho**. Both dates stay held.
4. Keep the example reference, check **Instruction recorded in the hospital system**, then choose **Record hospital change** and **No hospital reply**. No second submission is available.
5. Check the three items as if the hospital record had arrived, then choose **Confirm move**.
6. Choose **Switch to Thandi**, check identity and read the call wording. Choose **Reached and confirmed**, then **Back to my work**. Monday is occupied, Wednesday has been released and J.R. still needs a call.

Reset the shift and try **Declined** to see the original date survive without a move.

| Role | Address | What to try |
| --- | --- | --- |
| Theatre clerk | `/clerk` | The shift above, Wednesday's import rows, Thursday's list recheck |
| Theatre manager | `/manager` | Approve Tuesday's staffed opening, review an out-of-order offer, reassign overdue work, edit the handover |
| Hospital booker | `/booker` | Record CB-018's change, verify both ends, reconcile CB-021's missing reply |
| Practice coordinator | `/practice` | Verify CB-031's funding, record transport and released-patient follow-ups |
| Surgeon | `/surgeon` | Attest CB-026's side, review CB-035's priority |
| Anaesthetist | `/anaesthetist` | Recheck CB-019 after its date change |
| Pharmacy and stock | `/pharmacy` | Reserve or order lenses (case references only) |
| Finance reviewer | `/finance` | Link a ledger entry with cents, mark remittance, record what happened to former places |
| Site administrator | `/admin` | Suspend a member, then see their workspace closed in the switcher and the audit log |

An address can open one record with its page, such as `/clerk/openings/O-1` or `/booker/cases/CB-021`.

Roles see only what `docs/design/10-security.md` allows: a practice sees its own patients, a surgeon their own, pharmacy sees case references, and finance and administration can't open case records. The role picker shows how the shift moves between people. It is not access control.

## Controls

- Choose **3 days** for the day, week and agenda views. Choose a day heading for that list's details. Use the legend to highlight one status.
- Press **Ctrl K** or **⌘ K** to find a case. Try **021** to open the case with the missing hospital reply. Arrow keys move between bookings, Enter opens a record and Escape backs out.
- Use the staff portrait to change workspace. On a phone, the menu holds the workspace links.
- Use the moon in the header for dark mode. On smaller screens it is in **Preview options**, from the role picker.

## Run the live workspace

From the repository root, run `make setup` and then `make staff`. Open
`http://127.0.0.1:8090/`. Run `make staff-accounts` in another terminal
to get the sandbox credentials. The Go binary serves the workspace and API
on the same origin. A configured facility starts its own sign-in flow.

The signed-in account's current grants determine which workspaces are
available. Pages use the case directory, assigned tasks and the relevant
workflow endpoints. The Go service enforces scope and validates the evidence
submitted with each command. The browser keeps live records in memory.
`make workspace` starts the desk on the fictional shift instead.

The signed-in application shares the desk's navigation, calendar and
controls with the demo. The clerk's Today, Theatre lists and Openings screens
read from the facility service. The opening panel requests evidence, checks
the priority order and records the response. See the [desk guide](src/desk/README.md)
for how the screens fit together.

Each build loads only its own screens: `src/main.tsx`
imports `src/live-root.ts` for the live workspace and `src/desk/root.js` for
the demo.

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

Run `make test-staff-browser` to exercise the desk (`test/desk.mjs`) and the signed-in workflows through reporting on a disposable PostgreSQL database. On a busy machine, `STAFF_TEST_MINUTES=9 make test-staff-browser` gives the synthetic booking a longer lead time. Run `node --test workspace/test/*.test.mjs` for the workspace unit checks.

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

## Work in the live workspace

**Today** and **Decisions** show your work, replies you are waiting for and, when available, team tasks. Contact holds stay above the queue. The tabs flag overdue work first, then work due in the next hour. The full worklist uses the same deadline colours.

In **Waiting**, select **View receipt** to check an accepted offer. The waiting time starts with the recorded response. Only a separate review deadline can make it overdue. **Refresh work** updates the staff workspace. The time of this check is separate from the age of the hospital list.

On a phone, select **Briefing** to jump to the session and handover. **Back to work** returns to the queue. Today flags a previous day's handover or a note written before the current duty coordinator took over. Select a linked case reference to open its record.

Select a count in **Session overview** to see the matching rows in **Theatre lists**. The staff service shows visible bookings and funding checks. Lists open on the first current or upcoming session, or the most recent one if all have ended. Use the arrow keys to browse dates and Enter to select a session. The header and date strip flag lists without a published version and lists last checked more than 12 hours ago.

In **Worklist**, filter by deadline, owner or blocker. Open a task, then use **Previous task** and **Next task** to review the filtered set. **Escape** returns to the selected row. If you entered a reason or chose an assignee, choose **Keep editing** or **Discard changes** before switching tasks. The address keeps the filters and task selection. Drafts stay in the form and are lost on reload.

Where case search is available, press **Ctrl+K** or **⌘K** to focus it. Enter a full reference, or use the arrow keys to pick a match. Press Enter to open the case or Escape to clear the search.

Use **Find a task** to search the worklist by case, title or owner. In patient and reserve directories, choose **Booked** or **Waiting** and filter the visible cases. Opening a case and returning keeps the list search in memory. Reloading, switching sections or signing out clears it. The URL keeps the category only.

Use the sun or moon in the header to change appearance, including on the sign-in screen. On small screens, open the menu at the top left to reach the workspace switcher.

**Reports** use the cohorts, measures and permissions supplied by the service.


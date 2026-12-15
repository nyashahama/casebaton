<h1>
<picture>
  <source media="(max-width: 600px)" srcset=".github/casebaton-mobile.jpg">
  <img src=".github/casebaton.jpg" alt="CaseBaton — Elective theatre coordination" width="100%">
</picture>
</h1>

**CaseBaton helps hospital teams fill cancelled theatre slots.** Staff can find a patient who is ready for an earlier date, verify the change against the hospital’s booking system and follow both patients through their next steps.

The application includes **nine React workspaces**, a Go service, PostgreSQL, background workers and a reporting workflow that connects completed operations to payments. The first workflow covers adult elective cataract surgery for a single South African private facility.

[CaseBaton](https://casebaton.com/) · [Explore Monday’s opening](https://demo.casebaton.com/clerk/openings/O-1) · [50-second tour (MP4)](.github/media/overview.mp4) · [Read the transcript](.github/media/transcript.md) · [Run the full application](#run-the-full-application) · [Staff API](docs/api/README.md)

<picture>
  <source media="(max-width: 600px)" srcset=".github/media/today-mobile.png">
  <img src=".github/media/today.png" alt="The clerk’s Today screen with a 14:30 callback and a separate case on hold while the hospital checks a booking." width="100%">
</picture>

*Theatre clerk · Friday, 14:08 · Fictional records.* The hospital has confirmed K.M.’s new booking. Another change is missing a reply. The clerk can see which patient to call and which booking needs the booker’s attention.

## Try the Monday opening

The [public demo](https://demo.casebaton.com/) starts with a fictional Friday shift. Switch workspaces in the same tab to pick up work handed over by another member of staff. Changes stay in that tab.

| Open this workspace | What to look for |
| --- | --- |
| [Theatre clerk](https://demo.casebaton.com/clerk/openings/O-1) | Follow the dotted line from Monday’s 08:00 opening to CB-024 on Wednesday. Try a decline, then check which date stays booked. |
| [Practice coordinator](https://demo.casebaton.com/practice) | Find CB-012, the patient who cancelled. Their place on the waiting list and the task to agree a new date remain open. |
| [Hospital booker](https://demo.casebaton.com/booker) | Compare CB-018, ready for a change, with CB-021, where the reply is missing. Both places for CB-021 stay on hold. |
| [Finance reviewer](https://demo.casebaton.com/finance) | Compare a completed case awaiting payment with one still missing its ledger entry. |

<picture>
  <source media="(max-width: 600px)" srcset=".github/media/opening-mobile.png">
  <img src=".github/media/opening.png" alt="The reserve list for Monday. N.D. is ready and the other rows explain why an earlier offer cannot proceed." width="100%">
</picture>

The [workspace guide](workspace/README.md) covers all nine roles. The hospital owns the official booking. An accepted offer still needs a booker to verify the new date, the release of the old place and the link between the two entries.

## Run the full application

The signed-in application runs on Linux with Go, Node, Python and PostgreSQL 18. Check the [supported versions](DEVELOPMENT.md#tools-for-this-revision), then run these commands from the repository root.

```sh
make setup
make staff
```

Leave the server running. In a second terminal, run `make staff-accounts`. Open [the local staff application](http://127.0.0.1:8090/), sign in as `clerk` and follow the [staff rehearsal](DEVELOPMENT.md#run-the-staff-rehearsal). The rehearsal uses ten accounts across nine workspaces. The supervisor and manager share a workspace.

Stop the server with Ctrl+C and run `make stop` to stop the checkout’s database. To run the standalone fictional demo locally, use `make workspace` and open [the clerk’s shift](http://127.0.0.1:5180/clerk).

## Verify the end-to-end workflow

```sh
make test
make test-staff-browser
```

The [browser rehearsal](workspace/test/live.mjs) uses Chrome, the Go service and disposable PostgreSQL. It follows a synthetic case through a confirmed move, a completed operation, financial settlement and a revised report. The earlier report remains available for comparison.

![Signed-in finance workspace showing the second report revision in the synthetic staff rehearsal.](.github/staff-report.png)

*Staff rehearsal · Report revision 2.* The figures illustrate the software workflow. A hospital pilot needs its own approved environment, data sources, clinical rules, staff identities and recovery checks.

## How the application works

One Go service per facility serves the React and TypeScript workspaces and staff API on the same origin. Background workers process imports, expire offers and deliver queued staff email.

- **Booking conflicts.** PostgreSQL constraints prevent overlapping claims on the same patient, room or surgeon.
- **Lost responses.** The service saves a command receipt with the change and its audit event. A browser can retrieve the result by key. Stale updates are rejected.
- **Uncertain hospital bookings.** The booker reconciles both places against the hospital record. The team holds contact until the result is known and checks permission and the recipient before disclosing a date.
- **Outcomes.** Staff match procedures to the theatre register and collections to the ledger. A move can shorten one person’s wait even when the number of completed operations stays the same.

## Inside the repository

| Area | Start here |
| --- | --- |
| Staff screens and browser builds | [Workspaces](workspace/) · [Embedded staff UI](staffweb/) |
| Server, workflows and workers | [Server entry point](cmd/casebaton-staff/) · [Go packages](internal/staff/doc.go) · [Routes](internal/staff/routes.go) |
| Storage and provisioning | [Database guide](db/README.md) · [Migration command](cmd/casebaton-migrate/) · [Migration runner](internal/migrate/) |
| Integration and verification | [API reference](docs/api/README.md) · [OpenAPI](docs/design/openapi.yaml) · [Development](DEVELOPMENT.md) |
| Operations | [Facility setup](docs/facility-setup.md) · [Site checklist](docs/design/setup.md) · [Recovery](docs/design/11-operations.md) · [Deployment files](deploy/) |
| Documentation | [Index](docs/README.md) · [Architecture](docs/design/05-architecture.md) · [Glossary](docs/glossary.md) · [Offline handbook](docs/handbook.html) |

[CaseBaton website](https://casebaton.com/) · [Site source](site/README.md) · [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md) · [Media credits](.github/media-credits.md) · [License](LICENSE)

To open the handbook offline, select **Download raw file** on GitHub and open the HTML file in a browser.

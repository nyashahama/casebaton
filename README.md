<h1>
<picture>
  <source media="(max-width: 600px)" srcset=".github/casebaton-mobile.jpg">
  <img src=".github/casebaton.jpg" alt="CaseBaton — Elective theatre coordination" width="100%">
</picture>
</h1>

**CaseBaton helps hospital teams fill cancelled theatre slots.** Staff can find a patient who is ready for an earlier date, verify the change against the hospital’s booking system and follow both patients through their next steps.

The application includes **nine React workspaces**, a Go service, PostgreSQL 18, background workers and a reporting workflow that connects completed operations to payments. The first workflow covers adult elective cataract surgery for a single South African private facility.

[CaseBaton](https://casebaton.com/) · [Explore Monday’s opening](https://demo.casebaton.com/clerk/openings/O-1) · [50-second tour (MP4)](.github/media/overview.mp4) · [Read the transcript](.github/media/transcript.md) · [Run the full application](#run-the-full-application) · [OpenAPI contract](api/openapi.yaml)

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

The signed-in application runs on Linux with Go, Node, Python and PostgreSQL 18. See [DEVELOPMENT.md](DEVELOPMENT.md) for prerequisites, then run:

```sh
make setup
make staff
```

Leave the server running. In a second terminal, run `make staff-accounts`. Open [http://127.0.0.1:8090/](http://127.0.0.1:8090/) and sign in as `clerk`. The rehearsal uses ten accounts across nine workspaces (supervisor and manager share a workspace).

Stop the server with Ctrl+C and run `make stop` to stop the checkout’s database. To run the standalone fictional demo locally, use `make workspace` and open [http://127.0.0.1:5180/clerk](http://127.0.0.1:5180/clerk).

## Verify the end-to-end workflow

```sh
make test
make test-staff-browser
```

The [browser rehearsal](workspace/test/live.mjs) uses Chrome, the Go service and disposable PostgreSQL. It follows a synthetic case through a confirmed move, a completed operation, financial settlement and a revised report.

![Signed-in finance workspace showing the second report revision in the synthetic staff rehearsal.](.github/staff-report.png)

*Staff rehearsal · Report revision 2.* The figures illustrate the software workflow. A hospital pilot needs its own approved environment, data sources, clinical rules, staff identities and recovery checks.

## How the application works

One Go service per facility serves the embedded React/TypeScript workspaces and `/v1` staff API on the same origin. Background workers process imports, expire offers and deliver queued staff email.

- **Booking conflicts.** PostgreSQL `btree_gist` exclusion constraints and unique person claims prevent overlapping claims on the same patient, room or surgeon.
- **Lost responses.** Commands save an idempotency receipt and audit event in the same transaction. Clients recover lost replies by key, and stale versions return `412`.
- **Uncertain hospital bookings.** Claims stay held until the booker reconciles both slots against hospital readback.
- **Outcomes.** Staff match procedures to the theatre register and collections to the ledger so earlier service and additional completed operations are reported separately.

## Inside the repository

| Area | Start here |
| --- | --- |
| Staff workspaces (embedded UI) | [workspace/](workspace/) · [Workspace guide](workspace/README.md) |
| Server, workflows and workers | [cmd/casebaton-staff/](cmd/casebaton-staff/) · [internal/staff/doc.go](internal/staff/doc.go) · [routes.go](internal/staff/routes.go) |
| Storage and migrations | [db/README.md](db/README.md) · [cmd/casebaton-migrate/](cmd/casebaton-migrate/) · [internal/migrate/](internal/migrate/) |
| API contract | [api/openapi.yaml](api/openapi.yaml) |
| Operations and deployment | [docs/facility-setup.md](docs/facility-setup.md) · [docs/backup-restore.md](docs/backup-restore.md) · [deploy/](deploy/) |
| Development | [DEVELOPMENT.md](DEVELOPMENT.md) · [CONTRIBUTING.md](CONTRIBUTING.md) |

[CaseBaton website](https://casebaton.com/) · [Site source](site/README.md) · [Security](SECURITY.md) · [Media credits](.github/media-credits.md) · [License](LICENSE)

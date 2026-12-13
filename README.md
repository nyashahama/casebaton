# ![CaseBaton · Elective theatre coordination](.github/casebaton.jpg)

**CaseBaton is a full-stack application for hospital theatre teams.** When a patient cancels, staff can find someone ready to take the opening, verify the change in the hospital booking system and follow the operation through to financial settlement.

[Watch the 86-second demo](site/media/overview.mp4) · [Explore the workspaces](workspace/README.md) · [Run the application](#run-the-application) · [Staff API](docs/api/README.md)

![The theatre clerk’s Today dashboard with a callback due at 14:30, a contact hold, Monday’s session and a handover](site/media/today.png)

*Theatre clerk · Friday at 14:08 · Fictional records.* One patient can be called about Monday. Another booking still needs a hospital reply. The clerk sees both on the same screen.

## Follow one cancellation

The first workflow covers **adult elective cataract surgery at a single South African private hospital**. A Friday cancellation frees 45 minutes on Monday. A patient booked for Wednesday would like an earlier date.

| Step | What the team does in CaseBaton |
| --- | --- |
| 1. Release | Assign follow-up for the patient who cancelled. Confirm that the room and team are still available. |
| 2. Check readiness | Review patients who opted in, in priority order. Check funding, the clinical plan, anaesthesia and the lens against Monday’s date. |
| 3. Offer | Make one expiring offer. A patient who declines keeps their existing place. |
| 4. Verify | The booker changes the hospital list and checks that Monday is booked and Wednesday is released. A missing reply keeps both places on hold in CaseBaton. |
| 5. Call | Check contact permissions, record the outcome and assign any callback due on the next shift. |
| 6. Reconcile | Match the operation to the theatre register, link the payment and check who used Wednesday’s slot. An earlier date alone does not establish an extra operation. |

[Theatre list](site/media/sessions.png) · [Booking queue](site/media/booking.png) · [Finance](site/media/finance.png) · [Session reports](site/media/report.png) · [Audit log](site/media/audit.png)

## Run the application

**Explore a populated shift** with Node and npm. This mode uses fictional records in the browser.

```sh
make workspace
```

Open [the clerk’s dashboard](http://127.0.0.1:5180/clerk). Select **Review move** on the contact hold, then switch to **Hospital booker** from the workspace menu. [More scenarios](workspace/README.md)

**Run the Go service, React workspaces and PostgreSQL** on Linux with the [supported toolchain](DEVELOPMENT.md#tools-for-this-revision).

```sh
make setup
make staff
```

In a second terminal, run `make staff-accounts`. Open [the staff application](http://127.0.0.1:8090/) and sign in as `clerk`. Follow the [list import and funding rehearsal](DEVELOPMENT.md#run-the-staff-rehearsal). Stop the server with Ctrl+C, then run `make stop` to stop the local database.

## Verify the workflow

```sh
make test                # API contracts, application logic, database rules and documentation
make test-staff-browser  # signed-in workflows in Chrome against disposable PostgreSQL
```

The [browser rehearsal](workspace/test/live.mjs) uses ten staff accounts across nine workspaces. It checks that a confirmed move links to the completed operation, settlement and revised report. It also exercises lost replies and revoked access.

**Scope of the evidence.** The rehearsal uses synthetic cases, hospital responses and ledger records. A live facility must validate its identity provider, source records, clinical policies and recovery procedures. [Facility setup](docs/facility-setup.md) · [Backup and restore](docs/backup-restore.md)

## Inside the repository

| Area | Implementation |
| --- | --- |
| [Staff workspaces](workspace/) | React and TypeScript screens for clerks, managers, bookers, practices, clinicians, pharmacy, finance and administration |
| [Staff service](cmd/casebaton-staff/) | Go HTTP server, embedded browser applications, list imports, offer expiry and staff email |
| [Workflow packages](internal/staff/doc.go) | Access checks, command receipts, audit history, offers, booking changes, patient contact and reconciliation |
| [Database](db/README.md) | PostgreSQL 18 migrations, facility isolation and constraints against overlapping claims. [Migration command](cmd/casebaton-migrate/) |
| [Browser builds](staffweb/) | Go embeds for the workspace and the earlier upload and funding screens at `/staff` |
| [Deployment](deploy/) | Single-facility Docker Compose configuration, HTTPS, backup and recovery tools |
| [Marketing site](site/README.md) | Prerendered product tour, captioned film, field notes and pilot information |

[Developer setup](DEVELOPMENT.md) · [Contributing](CONTRIBUTING.md) · [Architecture](docs/design/05-architecture.md) · [OpenAPI 3.1](docs/design/openapi.yaml) · [All documentation](docs/README.md) · [Offline handbook](docs/handbook.html)

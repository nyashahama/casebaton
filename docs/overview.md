# CaseBaton overview

**An engineering handbook for elective cataract surgery in South African private hospitals · 7 December 2026**

On Friday, a patient booked for Wednesday accepts an earlier place on Monday’s theatre list. When can the coordinator tell them to come in?

The hospital owns the booking. A named booker must make the change and check both days. CaseBaton keeps track of the offer, the evidence and who owes the patient a call.

[Follow the booking from Wednesday to Monday](design/07-rules.md)

Read the [illustrated handbook](handbook.html) offline. On GitHub, choose **Download raw file** and open the saved HTML in a browser. The chapters and diagram sources are the editable originals.

## Read the design by question

- [Where does the design suite start?](design/README.md) Design v2.0 index, status, open site inputs and 16-point engineering checklist traceability.
- [What does the coordinator see on Friday?](design/09-interaction.md) Workstations, nine role workspaces and outstanding tasks.
- [Which list is current after a rejected upload?](design/13-flows.md) Visual workflows and sequence diagrams from clerk upload to verified move and report.
- [Who can change the hospital list?](design/05-architecture.md) System boundaries, containers, package DAG and 15 architecture decision records.
- [Which record follows the patient when the date changes?](design/06-data.md) All 80 PostgreSQL tables, exclusion constraints and append-only history.
- [What if the hospital reply never comes back?](design/07-rules.md#interrupted-operations-and-lost-acknowledgements) Dual-end readback, recovery and patient contact.
- [What does a site need to connect?](design/08-interfaces.md) Imports, staff commands, OpenAPI 3.1 contract and future adapter contracts.
- [Who may see or change a case?](design/10-security.md) Access, POPIA / GN 7198 privacy and clinical safety.
- [How does the duty team recover after an outage?](design/11-operations.md) Deployment, monitoring, restore drills and verification matrix (`V01`–`V13`).
- [Did moving the patient actually add an operation?](design/04-feasibility.md#evaluation-and-baseline-method) Pilot measures (`session-report/v3`), unit economics and delivery slices.
- [Why start with a hospital booker?](design/05-architecture.md#decision-records) Architecture decisions (`ADR-1`–`ADR-15`) and when to revisit them.
- [What exact rules govern workers, HTTP routes and UI?](design/14-domain.md) Implementation specifications (`14-domain.md` through `18-runtime.md`).
- [Where does the evidence come from?](design/sources.md) Published records, standards and source code.

## The design in one minute

1. Import the hospital’s published list, or let a clerk record a verified observation. Show when the source was last checked. Reconcile ambiguous identities before using a case.
2. Give each outstanding requirement one owner and a due time. A staff member records evidence from the responsible party. A change in date, side, procedure or provider can invalidate earlier evidence.
3. Register an opening only after the hospital confirms both the release and the available staffed time. Keep a separate follow-up for the patient whose surgery fell off the list.
4. Screen an opted-in reserve against clinical priority, resources, staff, the new date and funding. One clerk makes one offer. A decline, expiry or failed call preserves the patient’s existing place.
5. Record the proposed move before touching the hospital booking. Keep local claims on the patient and affected intervals. If the outcome is uncertain, the claims persist until staff reconcile both ends against the hospital record.
6. Link the final register, the patient’s former slot and the facility’s eventual collections. Compare completed operations in comparable staffed sessions and follow the effect on waiting patients.

The local staff API supports list publication, verified intake, readiness, clinical review, offers, priority departures, hospital readback, patient-contact records, register and finance reconciliation, reports, site administration, duty handover and recovery across 77 `/v1` routes. The synthetic rehearsal covers adult elective cataract cases at one facility. Site identity, clinical policy, live hospital and ledger connections, and financial return still require facility evidence. The API reference lists the staff roles, queues, commands and receipts. [Staff API](api/README.md) · [OpenAPI 3.1](design/openapi.yaml)

Go runs the staff API and three background workers. PostgreSQL holds the workflow records. The rehearsal app uses React and TypeScript with TanStack Router. Vite builds its browser assets and the Go web process serves them. [Stack decision](design/05-architecture.md#technology)

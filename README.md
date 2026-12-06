# CaseBaton

**An engineering handbook for elective cataract surgery in South African private hospitals · 6 December 2026**

On Friday, a patient booked for Wednesday accepts an earlier place on Monday’s theatre list. When can the coordinator tell them to come in?

The hospital owns the booking. A named booker must make the change and check both days. CaseBaton keeps track of the offer, the evidence and who owes the patient a call.

[Follow the booking from Wednesday to Monday](design/booking-protocol.md)

Read the [illustrated handbook](handbook.html) offline. On GitHub, choose **Download raw file** and open the saved HTML in a browser. The chapters and diagram sources are the editable originals.

## Read the design by question

- [What does the coordinator see on Friday?](design/service.md) Workstations, roles and outstanding tasks.
- [Which list is current after a rejected upload?](design/list-and-funding.md) Follow one funding task from the clerk’s import to the liaison’s verified decision.
- [Who can change the hospital list?](design/architecture.md) System boundaries and the staff application.
- [Which record follows the patient when the date changes?](design/records.md) Patients, procedures and bookings.
- [What if the hospital reply never comes back?](design/booking-protocol.md#what-to-do-after-the-acknowledgement-is-lost) Recovery and patient contact.
- [What does a site need to connect?](design/interfaces.md) Imports, staff commands and adapter contracts.
- [Who may see or change a case?](design/access-safety.md) Access, privacy and clinical safety.
- [How does the duty team recover after an outage?](design/operations.md) Deployment, monitoring and recovery.
- [Did moving the patient actually add an operation?](design/evaluation.md) Pilot measures and delivery.
- [Why start with a hospital booker?](design/decisions.md) Architecture decisions and when to revisit them.
- [What still needs to be demonstrated?](design/verification.md) Design checks and site acceptance.
- [Where does the evidence come from?](design/sources.md) Published records, standards and source code.

## Run the staff worklist

Run `make setup` and `make staff` to open the clerk’s worklist. A clerk can publish a corrected theatre list. An assigned funding liaison can review the new surgeon and record the cover for that booking. The rehearsal guide gives the two sign-ins and sample files. [Run the staff rehearsal](DEVELOPMENT.md#run-the-staff-rehearsal)

To work directly with the database, run `make setup`, `make run` and `make test`. Open `make sql` to inspect the same schema the release binary installs. The guides show how to set up a workstation, who owns each module, and which records to follow when a theatre list changes. [Developer workflow](DEVELOPMENT.md) · [Database schema](db/README.md)

## The design in one minute

1. Import the hospital’s published list, or let a clerk record a verified observation. Show when the source was last checked. Reconcile ambiguous identities before using a case.
2. Give each outstanding requirement one owner and a due time. A staff member records evidence from the responsible party. A change in date, side, procedure or provider can invalidate earlier evidence.
3. Register an opening only after the hospital confirms both the release and the available staffed time. Keep a separate follow-up for the patient whose surgery fell off the list.
4. Screen an opted-in reserve against clinical priority, resources, staff, the new date and funding. One clerk makes one offer. A decline, expiry or failed call preserves the patient’s existing place.
5. Record the proposed move before touching the hospital booking. Keep local claims on the patient and affected intervals. If the outcome is uncertain, the claims persist until staff reconcile both ends against the hospital record.
6. Link the final register, the patient’s former slot and the facility’s eventual collections. Compare completed operations in comparable staffed sessions and follow the effect on waiting patients.

**Implementation status.** The PostgreSQL schema and Go migration command run locally. The schema tests take a synthetic case from list correction through a funding decision and a separate booking move through register and ledger reconciliation. The clerk and funding liaison can run the complete list-to-funding workflow locally with synthetic cases. Site access, clinical rules, operational capacity, legal assignments and financial return still need facility-specific evidence. The first operational release covers adult elective cataracts and transfers within one facility.

**Proposed stack.** Go runs the staff API and background worker. PostgreSQL holds the workflow records. The staff app uses React and TypeScript with TanStack Router. Vite builds the browser assets and the Go web process serves them. [Stack decision](design/decisions.md#staff-application-stack)

## Maintain this package

Edit the chapters, then run `.venv/bin/python tools/render_handbook.py` from this directory. The renderer uses Python-Markdown and Graphviz to rebuild the handbook and diagrams. `make test` checks the generated files and local references. The single HTML file includes the recovery example and downloadable SQL, so readers can use both offline.

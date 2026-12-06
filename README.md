# CaseBaton

**A design handbook for elective cataract surgery in South African private hospitals · 6 December 2026**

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

## The design in one minute

1. Import the hospital’s published list, or let a clerk record a verified observation. Show when the source was last checked. Reconcile ambiguous identities before using a case.
2. Give each outstanding requirement one owner and a due time. A staff member records evidence from the responsible party. A change in date, side, procedure or provider can invalidate earlier evidence.
3. Register an opening only after the hospital confirms both the release and the available staffed time. Keep a separate follow-up for the patient whose surgery fell off the list.
4. Screen an opted-in reserve against clinical priority, resources, staff, the new date and funding. One clerk makes one offer. A decline, expiry or failed call preserves the patient’s existing place.
5. Record the proposed move before touching the hospital booking. Keep local claims on the patient and affected intervals. If the outcome is uncertain, the claims persist until staff reconcile both ends against the hospital record.
6. Link the final register, the patient’s former slot and the facility’s eventual collections. Compare completed operations in comparable staffed sessions and follow the effect on waiting patients.

**Status.** This is a design baseline for review and implementation planning. The local workflow and sources have been examined. The concurrency checks in the verification chapter ran against a disposable database. Site access, individual clinical rules, operational capacity, legal assignments and financial return still need facility-specific evidence. All worked examples use fictional identifiers. The design assumes one facility, adult elective cataracts and transfers within that facility for the first operational release.

**Proposed stack.** Go runs the staff API and background worker. PostgreSQL holds the workflow records. The staff app uses React and TypeScript with TanStack Router. Vite builds the browser assets and the Go web process serves them. [Stack decision](design/decisions.md#staff-application-stack)

## Maintain this package

Edit the chapters, then run `python3 tools/render_handbook.py` from this directory. The renderer uses Python Markdown and Graphviz to rebuild the handbook and diagrams. `python3 tools/render_handbook.py --check` checks their consistency and local references. The document can be shared by copying the single HTML file. No network connection is needed to read it or explore the recovery example.

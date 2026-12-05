# CaseBaton

**Elective surgery coordination · System design for South African private cataract day surgery · 6 December 2026**

A theatre coordinator opens Monday’s list on Friday. One patient still needs funding confirmation for that date. Another patient has withdrawn. The coordinator needs to know who can resolve the first case, whether the second opening is genuinely usable and which already-assessed patient can take it. The hospital must be able to account for the original patients, their appointments and the surgery that actually took place.

CaseBaton runs alongside the hospital’s operating list. It shows staff which cases are ready, who owns each outstanding action and what happened to each offer or proposed move. The hospital owns the booking. In the first release, named staff change and verify the hospital record. A later adapter can take over that step at sites that demonstrate the same safeguards. A patient accepting an earlier date and a hospital confirming the booking are separate events.

Read the chapters below on GitHub, or open the [illustrated handbook](handbook.html). On GitHub, choose **Download raw file** and open the saved HTML in a browser to use the offline edition. The Markdown chapters and diagram sources are the editable originals.

**Proposed stack.** Go runs the staff API and background worker. PostgreSQL holds the workflow records. The staff app uses React and TypeScript with TanStack Router. Vite builds the browser assets and the Go web process serves them. [Stack decision](design/decisions.md#staff-application-stack)

## Read the design by question

| Question | Chapter |
| --- | --- |
| Who uses this, what is on their screen and what can they decide? | [Service and workstations](design/service.md) |
| Which systems participate and which component owns each rule? | [System architecture](design/architecture.md) |
| What identifies a patient, an operation, a booking and a source revision? | [Records and invariants](design/records.md) |
| How does one move work, including a lost acknowledgement or an outside edit? | [Booking protocol](design/booking-protocol.md) |
| How do site imports, staff commands, hospital adapters and outcomes fit together? | [Interfaces and contracts](design/interfaces.md) |
| Who may see or change each fact? What protects the patient? | [Access, privacy and clinical safety](design/access-safety.md) |
| How do we deploy, monitor, stop and recover the service? | [Deployment and operations](design/operations.md) |
| How do we introduce it and tell whether patients and the facility benefited? | [Evaluation and delivery](design/evaluation.md) |
| Why these choices, and what would change them? | [Architecture decisions](design/decisions.md) |
| What has been checked, and what must be demonstrated later? | [Verification and open risks](design/verification.md) |
| Which published records, standards and GitHub files informed the design? | [Source notes](design/sources.md) |

## The design in one minute

1. Import the hospital’s published list, or let a clerk record a verified observation. Show when the source was last checked. Reconcile ambiguous identities before using a case.
2. Give each outstanding requirement one owner and a due time. A staff member records evidence from the responsible party. A change in date, side, procedure or provider can invalidate earlier evidence.
3. Register an opening only after the hospital confirms both the release and the available staffed time. Keep a separate follow-up for the patient whose surgery fell off the list.
4. Screen an opted-in reserve against clinical priority, resources, staff, the new date and funding. One clerk makes one offer. A decline, expiry or failed call preserves the patient’s existing place.
5. Record the proposed move before touching the hospital booking. Keep local claims on the patient and affected intervals. If the outcome is uncertain, the claims persist until staff reconcile both ends against the hospital record.
6. Link the final register, the patient’s former slot and the facility’s eventual collections. Compare completed operations in comparable staffed sessions and follow the effect on waiting patients.

**Status.** This is a design baseline for review and implementation planning. The local workflow and sources have been examined. The concurrency checks in the verification chapter ran against a disposable database. Site access, individual clinical rules, operational capacity, legal assignments and financial return still need facility-specific evidence. All worked examples use fictional identifiers. The design assumes one facility, adult elective cataracts and transfers within that facility for the first operational release.

## Maintain this package

Edit the chapters, then run `python3 tools/render_handbook.py` from this directory. The renderer uses Python Markdown and Graphviz to rebuild the handbook and diagrams. `python3 tools/render_handbook.py --check` checks their consistency and local references. The document can be shared by copying the single HTML file. No network connection is needed to read it or explore the recovery example.

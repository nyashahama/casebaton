# Service and workstations

The first customer is a hospital operator whose theatre lists contain recurring short cases and whose surgeons have funded, clinically assessed patients waiting. The operator needs evidence of additional completed operations and reduced avoidable disruption. A patient needs a clear account of their current date and the freedom to decline an earlier one. The theatre coordinator needs one place to see outstanding work and the person who can act on it.

## What happens during a working day

| Moment | User and decision | What they see or do | Observable result |
| --- | --- | --- | --- |
| Prepare the coming list | Clerk checks the hospital’s list and resolves identity exceptions | Facility, operating date, room, surgeon, expected interval, version and time checked | Every row refers to a source booking or appears in an exception queue |
| Work on readiness | Practice, clinician, funding liaison or theatre team attends to their own facts | Assigned cases, blocker, affected date, due time, source reference and how to record the outcome | A verified fact can close a task. A new or withdrawn fact can reopen it |
| Release time | Theatre manager verifies the room and team can still operate | Actual usable interval, surgeon, recovery capacity, latest safe offer time and evidence of release | A real opening has a local identifier. The original case retains an owner |
| Offer a date | Clerk sees the eligible list in clinical priority order | Suitability for this interval, waiting time, permitted contact method, last source check and reasons for any restriction | One offer reserves the relevant local resources. A dated response or expiry is recorded |
| Change the official list | Named hospital booker executes and reconciles the move | Existing booking, destination, case identity, expected source versions, patient acceptance and precise evidence required | The booking outcome is recorded. A fresh communication check permits confirmation or assigns a verified callback if a hold exists |
| Close the loop | Theatre clerk records actual outcome. Finance reconciles later | Register reference, operation date, old-slot disposition, original patient follow-up and reconciled receipts | Earlier service for a patient and additional cases for the hospital can be reported separately |

A South African private hospital’s clerk specification explicitly assigns the booking diary, changes and communications to this role. Sandton Eye Clinic lists funding, theatre time, special-lens delivery and the patient’s availability among the dependencies for cataract surgery. Exact authority and cutoffs vary by facility. [Isipingo role](https://joint-medical-holdings.careers-page.com/jobs/0ac8abc0-daaa-4591-a2cf-12cb5430e4bb) · [Sandton cataract instructions](https://sandtoneyeclinic.co.za/cataract-procedure-instructions-2024/)

## A booking that stays on the list

On Thursday the coordinator imports the Monday list. For case D, the practice has recorded approval for a different admission date. The service marks the funding check **needs verification**, creates one task for the practice funding liaison and displays the facility’s last practical decision time. The booking remains on Monday’s official list. The clerk can see that the task has an owner without seeing the patient’s full financial documents.

The liaison checks the scheme’s own record and obtains an applicable approval. They enter the source reference, applicable date, facility, procedure and time checked. The service verifies their role, reevaluates the current case version, closes the funding task and preserves both evidence revisions. If the liaison returns to an old screen after the surgeon changes the procedure, the write is rejected until they check the new scope. At the pre-list review the coordinator sees all applicable facts and their freshness. On Monday the clinical team performs its normal checks, and a register entry later confirms the outcome. [Walk through the clerk’s upload and the liaison’s save](list-and-funding.md)

If the issue is still open at the decision time, the duty coordinator escalates it to the hospital’s authorised list owner and arranges patient contact. The software cannot infer cancellation from an overdue task. The next branch depends on the hospital’s recorded decision. A resolved task counts as work completed. Calling it a prevented cancellation would require separate evidence.

A task moves from **open** to **in progress**, optionally to **awaiting evidence**, then to **resolved** or **withdrawn with reason**. Capture ownership, due time, last action and escalation contact throughout. A successor needs their own authority at the external source. Unavailable source evidence escalates to the named source owner or deputy. A staff member acknowledging a task changes its workflow state. Only valid evidence or an authorised disposition changes the case’s readiness. A later invalidation creates a new revision of the task and keeps the original history.

## What belongs on each screen

| Surface | Primary action | Essential states and permissions |
| --- | --- | --- |
| Coordinator worklist | Select a facility and session, then open the next unresolved item | Default order is overdue work, upcoming deadlines, then list order. Filters cover owner, date and blocker. The source timestamp and stale status stay in view. An empty result distinguishes a clear list from missing imports |
| Case record | Review or attest one requirement | Show the exact case, planned operation and side, date, owner, supporting record, verifier and validity. A changed booking shows which facts need rechecking. A coordinator can route a clinical question to its owner |
| Practice or clinical inbox | Resolve an assigned request | Show only patients assigned to the practice or clinician at the active facility. A surgeon can attest within their scope. Anaesthetic decisions go to the designated anaesthesia team |
| Opening and reserve list | Open one candidate’s record and place an offer | Show reason for the opening, actual staffed minutes, fit, clinical tier, waiting order and opt-in. Explain each exclusion to authorised staff. Changing who is offered first requires an attributable reason within the site priority policy |
| Move reconciliation | Establish what the hospital actually did | Show expected and observed origin and destination side by side, the current owner and the permitted next action. An uncertain outcome stays visible through shift handover |
| Session close and outcomes | Reconcile register cases and unresolved follow-ups | Distinguish booked, completed, cancelled, unavailable evidence and pending finance. A manager sees aggregate throughput and guardrails. Finance sees the minimum episode and ledger references needed |

One outstanding task has a single owner or an explicitly assigned on-duty role. Reassignments record who accepted it. Overdue work escalates to the duty coordinator or clinical lead in the site roster. A task stays visible until resolved, withdrawn with reason or handed over. A warning colour always has a text label. The interface supports keyboard operation, screen readers, enlarged text and low-bandwidth staff workstations. The patient can use a staffed phone channel and their preferred language without opening an account.

## Readiness belongs to a particular booking

| Fact | Accountable evidence | When to recheck |
| --- | --- | --- |
| Procedure, eye and clinical suitability | Surgeon and designated anaesthesia team attest their respective decisions in the clinical record | A relevant change of procedure, side, clinician, date, clinical condition, review expiry or a subsequent withdrawal |
| Funding | Scheme approval reference, or an authorised facility financial decision for a different funding route, with dates, plan, facility, procedure and provider scope | A proposed move outside recorded coverage or after expiry. Cover and collection are separate facts |
| Lens, equipment and team | Named theatre/pharmacy staff verify the clinician-specified item, room, staffing, anaesthesia and recovery resources | A change in case, interval, surgeon, item availability or staffing |
| Patient arrangements | Verified patient or authorised delegate accepts or declines the particular offer. Staff record contact, accessible communication and any transport/escort issue relevant to the site protocol | A different offer, withdrawal, changed arrangements, or loss of reachability |
| Clinical priority and queue position | Dated clinical priority from the responsible team and the hospital’s waiting-list order | Priority revision, transfer of care or another patient with a higher claim under the site policy |

Readiness is computed from the applicable, current evidence for a specified action. A patient can be eligible to be contacted while still needing to agree to the offered date. A patient can agree and then need a new funding check before the move can start. The hospital retains the final clinical and day-of-surgery checks. The system never derives fitness from a completed form.

## Boundaries of the first release

The first service covers staff at one private facility and their explicitly affiliated practices. It supports patients already booked later and assessed patients waiting for their first date. An elective cataract case concerns one intended procedure and side. A second eye is a distinct case. Emergencies, clinical advice, clinical consent, a scheme’s authorisation decision and payment processing remain in their existing clinical or financial systems. Staff can mark an emergency displacement and safeguard the displaced patient’s follow-up.

The minimum usable service includes a worklist, accountable evidence, patient choice, manual hospital reconciliation and a linked outcome. A patient portal, predictive scoring, autonomous outreach and cross-facility transfers add obligations and have no demonstrated need for this first operating model.

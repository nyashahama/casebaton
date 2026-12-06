# Glossary

These are the terms the code, schema and API use. Where a term names a table, the table is shown in brackets.

## People and authority

**Facility.** One hospital site. Every row in the database belongs to a facility, and one staff process serves one facility. [`facility`]

**Staff member.** A person who signs in. Local identities are matched to the hospital identity provider on issuer and subject. [`staff`]

**Grant.** A capability given to a staff member at facility, practice, source or case scope, such as `verify_funding` or `create_offer`. Every read and command checks current grants inside its transaction. [`staff_grant`]

**Named booker.** The hospital staff member who makes a booking change in the hospital's own system. CaseBaton issues them an instruction. It never changes the hospital booking itself.

**Site policy.** The facility's approved rules, such as candidate priority, evidence age, offer window and reporting thresholds. [`site_policy`]

**Site controls.** Switches that enable list imports, offers, booking moves, patient contact and exports. A site starts with imports only, in **shadow operation**, and enables the rest after approval. [`site_control`]

## Hospital records

**Source.** A hospital system that CaseBaton reads, such as the theatre list. Each source has an owner and a deputy. [`source_system`]

**Epoch.** One approved generation of a source's identifiers. A source has at most one active epoch. Identity links and observations belong to an epoch, and a new epoch with a reviewed mapping is needed after the vendor resets its identifiers. [`source_epoch`]

**Observation.** A dated fact that a staff member or import read from a source, together with a reference to where it was read. CaseBaton keeps every observation and never edits one. A newer observation supersedes it. [`source_observation`, `booking_observation`]

**Reference** (fields ending in `Ref`). An opaque pointer to a record in the hospital's system, such as `hospital-review-42`. References hold no names, diagnoses or contact details.

**Publication.** A theatre list upload that passed validation and became the current list for its session. A rejected upload leaves the previous publication in place. [`roster_import`]

**Source issue.** A booking that went missing from a new list, or a fact that conflicts with the case. It holds dependent work until the source owner reconciles it. [`source_issue`]

**Identity link.** A reviewed mapping from a source key to a local person, case or booking. Each change is kept as a revision. [`identity_link_revision`]

## Cases and work

**Case.** One planned operation for one patient, such as a left cataract. The case keeps its ID when the booking date changes. [`operative_case`]

**Booking.** A place on a hospital theatre list. A booking can gain new observations or a new hospital ID while the case stays the same. [`booking`]

**Task.** One outstanding requirement with one owner and a due time, such as funding cover for a booking. A task keeps its identity across corrections, and its history is kept as revisions. [`work_task`, `task_revision`]

**Evidence.** A recorded check of a clinical, anaesthesia, resource or funding requirement, scoped to a procedure, side, provider and date. Funding evidence uses the same table with `kind = 'funding'`. A change to any of these can invalidate it. [`readiness_evidence`]

## Openings, offers and moves

**Release.** A hospital booking that was cancelled or deferred. The displaced patient gets a **follow-up** task of their own.

**Opening.** Theatre time that the theatre lead has confirmed is genuinely free and staffed, with a cutoff. Only an opening can be offered. [`opening`]

**Reserve permission.** A patient's verified choice to be offered an earlier date, with channel and date preferences. A withdrawal stops new offers. [`reserve_permission`]

**Offer.** One expiring proposal of an opening to one eligible patient. Declining or letting it expire keeps the patient's existing booking. [`offer`]

**Claim.** A local lock on a patient, room or surgeon interval. Database constraints stop two offers or moves from holding overlapping claims. An offer takes the claims, an accepted offer passes them to its move, and they persist until the move is reconciled. [`offer_person_claim`, `offer_resource_claim`]

**Move.** The accepted change from an **origin** (the current booking or waiting-list entry) to a **destination** (the opening). Its states are prepared, submitted, confirmed, not applied, unknown, conflict, superseded and withdrawn. [`booking_move`]

**Endpoint.** The origin or destination of a move. [`booking_endpoint`]

**Readback.** Reading both endpoints from the hospital record after the named booker acts. Only readback can confirm or refuse a move. A timeout or an empty search cannot.

**Reconciliation.** Recording the readback result against a move. A terminal result releases its claims.

## Outcomes and reports

**Register entry.** The operative register's record that an operation took place. Only a register entry counts as a completed operation. A booking or move never does. Corrections are kept as revisions. [`operative_register_entry`, `operative_register_revision`]

**Posting.** A ledger entry for a case, such as a collection, cost or reversal. A **settlement** records when the ledger later settled it. [`finance_posting`]

**Slot disposition.** What happened to a move's former and new slots: unresolved, completed, idle, closed, censored or a new staffed opening. [`slot_disposition`]

**Cohort.** A frozen set of staffed sessions and cases chosen before analysis, so that a report can be compared and reproduced. [`reporting_cohort`]

**Report run.** One saved revision of a staffed-session report, with its method, source cutoff and measures. A late correction produces a new revision and leaves the old one unchanged. [`report_run`]

## Reliability

**Command.** A POST that changes state. It carries an idempotency key, and the write, receipt and audit event commit in one transaction.

**Receipt.** The saved result of a command, returned again for the same key and readable through `GET /command-receipt`. [`command_receipt`]

**Booking journal.** Write-once markers on storage independent of the database. A marker is written before a booking instruction or patient contact is issued, so that a database restore cannot cause an instruction to be issued twice.

**Recovery generation.** A counter in the booking journal, advanced after a database restore. A new generation **fences** offers, submissions and instructions until staff review possible effects and release the fence.

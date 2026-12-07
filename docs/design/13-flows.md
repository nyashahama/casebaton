# 13 Workflows and sequences

## Today versus with CaseBaton

**Today (observed in South African private hospital practice; to be baselined in Slice 0, 01 §Baseline)**

```text
Patient A cancels Monday ─▶ Clerk checks spreadsheets & phone list ─▶ Calls Patient B (booked Wed)
   │                             (funding / lens / wrong-eye checks        (provisional vs official
   │                              scattered across portals & emails)        date easily confused)
   ▼
Booker edits hospital diary ─▶ Screen drops or 2nd clerk books same slot ─▶ Double-booking or lost slot
   │                                                                          (no dual-end readback)
   ▼
Wednesday slot stays empty (or unmeasured) ─▶ Moved booking counted as "extra operation"
   └─ Displaced Patient A follow-up tracked informally on sticky notes or email
```

**With CaseBaton**

```text
Full list published (Rev 7→9) ─▶ Explicit cancellation ─▶ Displaced A gets owned follow-up task
   ▼                                                           + theatre lead verifies staffed opening
Opted-in B screened (clinical, anaesthesia, lens, Monday funding, priority order)
   ▼
Single-winner offer (PostgreSQL person + btree_gist room/surgeon claims) ─▶ B accepts before expiry
   ▼
Move submitted (immutable intent) ─▶ Independent journal marker ─▶ One-time handoff to named booker
   ▼
Booker changes hospital list & reads back BOTH ends ─▶ Confirmed (claims clear) or Unknown (held!)
   ▼
Hold check passes ─▶ Witnessed patient call ─▶ Register + vacated-slot chain + ledger report true gain
```

## Flagship visual workflows

### List upload, rejection, stale save and receipt recovery (`UC3`, `UC6`)

![Revision 7 published, Revision 8 rejected keeping Revision 7 live, Revision 9 changes surgeon causing 412 stale save, and lost HTTP reply recovered via command receipt.](../diagrams/import-funding.svg "A rejected upload never replaces the published list. When a corrected revision changes the surgeon, a stale funding form fails 412 without writing, and a lost reply after commit recovers cleanly via GET /command-receipt.")

### Offer, move, journal handoff and dual-end readback (`UC11`–`UC14`)

![Offer and move lifecycle from open offer through journal-marked handoff to dual-end reconciliation.](../diagrams/move.svg "Claims transfer atomically from offer to prepared move and persist across unknown or conflict outcomes until both hospital endpoints are verified.")

### Post-restore disaster recovery fencing (`UC22`)

![Database restore followed by journal generation bump, automatic session and effect fencing, orphan marker scan, resolution and release.](../diagrams/recovery.svg "Independent journal markers survive PostgreSQL rollback, automatically fence new effects and force reconciliation of every possible external action made in the backup gap.")

---

## Detailed sequences

### 1. OIDC + MFA sign-in and first-login invitation acceptance (`UC1`)

```mermaid
sequenceDiagram
  participant B as Staff browser
  participant S as casebaton-staff
  participant DB as PostgreSQL 18
  participant IdP as Hospital OIDC IdP
  B->>S: GET /auth/login
  S->>DB: DELETE expired challenges · INSERT staff_login_challenge (state_digest, browser_digest, nonce, 5m)
  S-->>B: 303 See Other to IdP (PKCE S256, state, nonce, acr_values) + __Host-casebaton_login
  B->>IdP: Authenticate + MFA
  IdP-->>B: 302 /auth/callback?code=...&state=...
  B->>S: GET /auth/callback + __Host-casebaton_login (verifier)
  S->>DB: DELETE staff_login_challenge WHERE state_digest & browser_digest RETURNING nonce (consumed first)
  S->>IdP: Token exchange (PKCE verifier, no redirects, 10s timeout)
  IdP-->>S: Signed ID token (sub, aud, azp, nonce, acr, email, email_verified, exp)
  S->>S: Verify signature, nonce, aud/azp & exact acr == CASEBATON_OIDC_REQUIRED_ACR
  opt email_verified == true
    S->>DB: SELECT accept_invitation(issuer, sub, email)
  end
  S->>DB: INSERT staff_session (token_digest, csrf_digest, recovery_generation, min(exp, now+8h))
  S-->>B: 303 / + __Host-casebaton_staff (HttpOnly, Secure, SameSite=Lax)
```

### 2. Full-session list upload, rejection and corrected publication (`UC3`)

```mermaid
sequenceDiagram
  participant C as Clerk browser
  participant S as casebaton-staff API
  participant DB as PostgreSQL 18
  participant W as Import worker
  C->>S: POST /imports (Idempotency-Key, manifest Rev 8 + roster CSV)
  S->>DB: T3: require_site_action('import') · reserve (file_key, revision) · INSERT roster_import(received) + roster_upload + receipt
  S-->>C: 202 {commandId, importId: I8, statusUrl}
  W->>DB: T4: SELECT roster_import(received) FOR UPDATE SKIP LOCKED · lock_import_session · lock_import_links
  W->>W: Parse CSV rows → record 2 endsAt <= startsAt (invalid_interval)
  W->>DB: UPDATE roster_import SET state='rejected', problem_code='invalid_interval', record=2, field='endsAt' · trigger opens source_issue
  C->>S: GET /imports/I8
  S-->>C: 200 {state: "rejected", publishedRevision: 7, problem: {code: "invalid_interval", record: 2, field: "endsAt"}}
  Note over C,DB: Worklist stays on Rev 7 until corrected Rev 9 (surgeon DR4→DR5) is uploaded
  C->>S: POST /imports (new Idempotency-Key, Rev 9)
  W->>DB: T4: stage booking_observations · upsert funding & clinical_list_review tasks · state='published' · auto-resolve invalid_interval · bump Case D v3→v4
```

### 3. Funding verification, `412` stale save and lost-reply receipt recovery (`UC6`)

```mermaid
sequenceDiagram
  participant L as Funding liaison
  participant S as casebaton-staff
  participant DB as PostgreSQL 18
  L->>S: POST /cases/D/evidence (If-Match: "3", Idempotency-Key: K1, provider: DR4)
  S->>DB: HoldCaseAccess · lock_funding_list · CASE D version is 4 (DR5 from Rev 9) ≠ 3
  S-->>L: 412 {code: "version_changed", caseId: "D", currentVersion: 4}
  L->>S: GET /cases/D
  S-->>L: 200 (provider: DR5, ETag: "4")
  L->>S: POST /cases/D/evidence (If-Match: "4", Idempotency-Key: K2, APP-91 for DR5 Monday)
  S->>DB: T5: INSERT readiness_evidence(E2) · resolve work_task(T1) · Case D v4→v5 · INSERT command_receipt(K2) + audit_event · COMMIT
  S--xL: HTTP reply lost (network drop after commit)
  L->>S: GET /command-receipt (Idempotency-Key: K2, Command-Operation: record_case_evidence)
  S->>DB: Re-check active verify_funding grant & assignment · read command_receipt(K2) · audit read
  S-->>L: 200 {commandId, caseVersion: 5, evidenceId: E2, taskState: "resolved", fundingStatus: "verified"}
  Note over S,DB: Zero duplicate E2 rows — if liaison grant was revoked first, returns 403 not_permitted
```

### 4. Clinical list mismatch detection and two-owner resolution (`UC5`, `UC4`)

```mermaid
sequenceDiagram
  participant W as Import worker
  participant DB as PostgreSQL 18
  participant O as Source owner
  participant D as Assigned surgeon
  W->>DB: Rev 7 lists "right" eye while Case D intended side is "left"
  W->>DB: Publish Rev 7 · INSERT source_issue(booking_clinical_mismatch) + work_task(clinical_list_review, owner: surgeon)
  Note over DB: funding_applies() & opening_review block decisions while mismatch or issue is open
  W->>DB: Corrected Rev 8 publishes "left" eye (matched_clinical_list_row = true)
  O->>DB: POST /sources/{s}/issues/{i}/actions {action: "reconcile", sourceRef}
  D->>DB: POST /tasks/{t}/actions {action: "resolve", bookingObservationId, reason}
  DB->>DB: T6: verify clinical_list_review_ready(obs) · INSERT readiness_evidence · resolve task
```

### 5. Release follow-up, staffed opening, candidate screening and expiring offer (`UC7`–`UC11`)

```mermaid
sequenceDiagram
  participant TL as Theatre lead
  participant CL as Theatre clerk
  participant S as casebaton-staff
  participant DB as PostgreSQL 18
  Note over DB: Published list marks Patient A's Monday 08:00–08:40 as "cancelled"
  TL->>S: POST /bookings/{A}/release-follow-up {bookingObservationId}
  S->>DB: T7: ensure_release_follow_up() → displacement_follow_up task owned by source owner
  TL->>S: POST /openings {followUpTaskId, bookingObservationId, resourceCheckRef, usableUntil}
  S->>DB: T7: INSERT vacant booking_endpoint + capacity_release + opening(staffed, v1)
  CL->>S: GET /openings/{opening}/candidates
  S->>DB: Evaluate priorityOrder → waiting_since → case.id + clinical/anaesthesia/resource/funding blockers
  S-->>CL: 200 ranked candidates (openingVersion: 1, policyId, observationIds)
  CL->>S: POST /openings/{opening}/offers (If-Match: "1", Idempotency-Key, Case B)
  S->>DB: T8: lock_offer_context · check priorityOrder (or consume approved priority_departure) · INSERT offer(open)
  DB->>DB: Trigger offer_claim_acquisition: INSERT offer_person_claim(B) + offer_resource_claim(Mon & Wed room+surgeon via btree_gist)
  S-->>CL: 201 {offerId, state: "open", version: 1, expiresAt}
```

### 6. Competing offer race and expiry boundary (`UC11`, `UC12`)

```mermaid
sequenceDiagram
  participant C1 as Clerk 1 (Mon 08:00–08:40)
  participant C2 as Clerk 2 (Mon 08:20–09:00)
  participant DB as PostgreSQL 18 (btree_gist)
  participant EXP as Expiry worker (1s)
  par Concurrent overlapping offers on OR-1
    C1->>DB: T8: INSERT offer_resource_claim(OR-1, [08:00,08:40))
    C2->>DB: T8: INSERT offer_resource_claim(OR-1, [08:20,09:00)) (blocks on GiST index)
  end
  DB-->>C1: COMMIT → 201 offer created
  DB-->>C2: SQLSTATE 23P01 exclusion violation → ROLLBACK → 409 resource_claimed (zero partial claims)
  Note over DB,EXP: At expiresAt, clerk acceptance races 1s expiry sweep
  par Accept vs Expire
    C1->>DB: T9: UPDATE offer SET state='accepted' WHERE version=1 AND clock_timestamp() < expires_at
    EXP->>DB: T10: SELECT offer WHERE state='open' AND expires_at <= statement_timestamp() FOR UPDATE SKIP LOCKED
  end
  Note over DB: Exactly one CAS wins — decline/expiry releases claims, accept creates prepared move atomically
```

### 7. Staff-mediated move submission, journal-marked handoff and dual-end readback (`UC13`, `UC14`)

```mermaid
sequenceDiagram
  participant BK as Named hospital booker
  participant S as casebaton-staff
  participant DB as PostgreSQL 18
  participant J as Independent journal
  participant H as Hospital scheduler
  BK->>S: POST /moves/{M7}/submit (If-Match: "1", fresh origin & dest observations)
  S->>DB: T11: recheck eligibility · UPDATE booking_move → submitted (operation_key=OP7) + INSERT move_attempt
  S-->>BK: 201 {state: "submitted", version: 2, operationKey: "OP7", nextAction: "request_named_handoff"}
  BK->>S: POST /moves/{M7}/execution-instructions (If-Match: "2", Idempotency-Key: K_H)
  S->>DB: Lock move · validateHandoff · compute cutoff ≤ min(usable_until, now+2m, obs+5m)
  S->>J: MarkBooking(F1, OP7, gen=1) → O_CREAT|O_EXCL + file.Sync() + dir.Sync()
  J-->>S: {ref: "F1-OP7.booking", fresh: true}
  S->>DB: T12: recheck grant & eligibility · INSERT effect_marker_reference + move_handoff · save verify-only receipt · COMMIT
  S-->>BK: 201 {instructionStatus: "issued", instruction: {handoffId, usableUntil, endpoints}}
  Note over BK,S: Any retry or GET /command-receipt returns instructionStatus: "verify_hospital_record"
  BK->>H: Execute native hospital move (own hospital credentials)
  BK->>H: Read back BOTH destination (Mon booked) AND origin (Wed released)
  BK->>S: POST /moves/{M7}/reconciliations (If-Match: "2", outcome: "confirmed", both endpoints, finalityRef)
  S->>DB: T13: check_move_readback() + check_move_arrangement() · move→confirmed · opening→filled · release claims
  S-->>BK: 201 {state: "confirmed", version: 3, reconciliationId}
```

### 8. Lost hospital acknowledgement and shift handover (`UC14`, `UC21`)

```mermaid
sequenceDiagram
  participant BK1 as Day booker
  participant S as casebaton-staff
  participant DB as PostgreSQL 18
  participant BK2 as Next-shift booker
  BK1->>S: POST /moves/{M7}/reconciliations {outcome: "unknown", ...}
  S->>DB: Move → unknown (version 3) · ALL person & resource claims STAY ENFORCING (no expiry)
  BK1->>S: POST /handover {body: "M7 unknown — hospital screen froze", baseRevision: 3}
  S->>DB: Append handover_note revision 4
  Note over BK1,BK2: Shift changes — Patient B receives "hospital is checking your booking" callback
  BK2->>S: GET /duty & GET /moves (sees M7 in duty queue + handover rev 4)
  BK2->>S: POST /moves/{M7}/reconciliations (fresh dual-end proof: confirmed | not_applied | superseded)
  S->>DB: Terminal transition verified → claims released atomically
```

### 9. Post-confirmation patient contact, hold suppression and witnessed outcome (`UC15`)

```mermaid
sequenceDiagram
  participant CL as Theatre clerk
  participant S as casebaton-staff
  participant DB as PostgreSQL 18
  participant J as Independent journal
  CL->>S: POST /moves/{M7}/patient-contact (If-Match, bookingId, bookingObservationId, permissionId, recipient proofs)
  S->>DB: Lock move & case · verify confirmed, contact_enabled, current booking obs & opt-in
  alt Active contact_hold OR confirmation_suppressed OR booking changed
    S->>DB: Open 30-min callback work_task · save receipt(contactStatus: "suppressed") · COMMIT
    S-->>CL: 201 {contactStatus: "suppressed", reason, followUpTaskId}
  else All safety checks pass
    S->>J: MarkContact(F1, effectKey, gen=1) → O_CREAT|O_EXCL + fsync
    J-->>S: {ref: "F1-{key}.contact", fresh: true}
    S->>DB: T14: INSERT effect_marker_reference + contact_attempt · save verify-only receipt · COMMIT
    S-->>CL: 201 {contactStatus: "authorised", attemptId, instruction: {usableUntil}}
    CL->>S: POST /moves/{M7}/patient-contact/{attempt}/outcomes {outcome: "delivered" | "not_reached", resultRef}
    S->>DB: INSERT contact_outcome (opens callback work_task + nextReviewAt if not_reached/wrong_recipient/ambiguous)
    S-->>CL: 201 {outcomeId, outcome}
  end
```

### 10. Operative register, finance settlement, vacated-slot chain and suppressed report (`UC16`–`UC18`)

```mermaid
sequenceDiagram
  participant REV as Register / Finance / Report reviewer
  participant S as casebaton-staff
  participant DB as PostgreSQL 18
  REV->>S: POST /sources/{s}/outcome-observations {kind: "register"|"finance"|"slot", reference, observedAt}
  S-->>REV: 201 {sourceObservationId}
  REV->>S: POST /cases/{B}/outcomes (If-Match, kind: "register", disposition: "completed")
  S->>DB: INSERT operative_register_entry + operative_register_revision(rev 1)
  REV->>S: POST /moves/{M7}/slot-dispositions (endpointKind: "origin", disposition: "idle" | "staffed_opening")
  S->>DB: check_slot_disposition() · INSERT slot_disposition(rev 1)
  REV->>S: POST /cases/{B}/outcomes (kind: "finance", collection + optional reversal) & (kind: "finance_settlement")
  S->>DB: finance_reversal_balance enforces remaining_minor >= 0 · finance_settlement appends witness
  REV->>S: POST /reports/sessions {cohortId, sourceAsOf}
  S->>DB: T15: session-report/v3 counts distinct register completions, closes slot chains, stores report_run + measures
  REV->>S: GET /reports/sessions?cohortId=...
  S-->>REV: 200 measures (suppressed: true where cell count < reportingMinimumCellSize)
```

### 11. Database restore fencing and staff email outbox delivery (`UC22`, `UC24`)

```mermaid
sequenceDiagram
  participant OP as Operator / Supervisor
  participant J as Independent journal
  participant S as casebaton-staff
  participant DB as PostgreSQL 18
  participant SMTP as SMTP provider
  Note over OP,DB: Disaster restore to point T0 (missing effects written after T0)
  OP->>J: Increment generation file: 1 → 2
  Note over S,DB: All gen-1 cookies now fail 401 — new gen-2 sessions have EffectsFenced = true
  OP->>S: POST /recovery/reviews (If-Match: "2", commonPoint: T0)
  S->>J: List all F1-*.{booking,contact} markers
  S->>DB: INSERT recovery_gate(gen=2) + recovery_review per orphan marker
  loop For each orphan marker
    OP->>S: POST /recovery/reviews/{r}/resolutions (If-Match: "1", dispositionRef)
    S->>DB: UPDATE recovery_review SET reconciled_at=now(), version=2
  end
  OP->>S: POST /recovery/releases (If-Match: "2", sourceReviewRef)
  S->>DB: Verify 0 pending reviews · UPDATE recovery_gate SET released_at=now() → EffectsFenced = false
  Note over S,SMTP: Concurrent outbox worker (1m notice sweep + 5s delivery loop)
  S->>DB: QueueWorkNotices (advisory lock) → INSERT outbox_event(email.work_waiting, count only)
  S->>DB: DeliverNextEmail (FOR UPDATE SKIP LOCKED, 2m lease) → INSERT delivery_attempt(started)
  S->>SMTP: Send plain-text zero-PII email (TLS 465 / STARTTLS, 30s timeout)
  S->>DB: finishEmail (WithoutCancel): done/delivered OR pending + attempt² min backoff (quarantined at 8)
```

# CaseBaton workspaces

Every role's workspace, running on one fictional working day at one facility (Friday 13 March 2026, 14:08). There is no backend: one in-browser store holds the records, so work handed on in one workspace is waiting in the next.

```
make workspace        # or: cd workspace && npm ci && npm run dev
```

Open http://127.0.0.1:5180 and choose who to sign in as. Switch people from the menu at the bottom of the sidebar. Changes last until the tab closes. **Restore Friday 14:08 records** in the same menu starts the day again.

| Role | Address | What to try |
| --- | --- | --- |
| Theatre clerk | `/clerk` | Offer Monday 08:00 to CB-024, record the answer, call K.M., resolve Wednesday's import rows |
| Theatre manager | `/manager` | Confirm Tuesday 11:15 is staffed, review an out-of-order offer, reassign overdue work, edit the handover |
| Hospital booker | `/booker` | Record the booking change for CB-018, verify both ends, reconcile CB-021's missing reply |
| Practice coordinator | `/practice` | Verify CB-031's funding, record transport and released-patient follow-ups |
| Surgeon | `/surgeon` | Attest CB-026's side, review CB-035's priority |
| Anaesthetist | `/anaesthetist` | Recheck CB-019 after its date change |
| Pharmacy and stock | `/pharmacy` | Reserve or order lenses (case references only) |
| Finance reviewer | `/finance` | Link ledger entries, raise queries, record former-slot dispositions |
| Site administrator | `/admin` | Change grants, suspend or invite members, read the audit log |

Roles see only what `design/access-safety.md` allows: a practice sees its own patients, a surgeon their own, pharmacy sees case references, and finance and administration can't open case records.

The type, colours, fonts, mark and icons are the marketing site's (`@site` points at `site/src`), so the product screens on the site and the workspaces are one design. The records live in `src/data/seed.ts`; the actions in `src/data/store.tsx` are where a later integration would call the staff API (`docs/backend-api.md`).

## Wiring in the staff API

Every change goes through one action in `src/data/store.tsx`. Each action clones the state, applies the change and writes an audit entry. To integrate an action, replace its body with the staff API call and refresh the affected reads. Routes, headers, versions and idempotency rules are in [`docs/backend-api.md`](../docs/backend-api.md).

| Store action | Staff API (relative to `/v1/facilities/{facility}`) |
| --- | --- |
| `signIn` | `POST /v1/login`, `GET /v1/session` |
| `setTaskState`, `reassign` | `GET /tasks`, `POST /tasks/{taskId}/actions` |
| `verifyFunding` | `GET /cases/{caseId}?openingId=`, `POST /cases/{caseId}/evidence` (funding) |
| `attest`, `recordLens`, `recordArrangement` | `POST /cases/{caseId}/evidence` (clinical, anaesthesia, resource) |
| `approveOpening` | `GET /bookings/{bookingId}/release-follow-up`, `POST /openings` |
| `returnOpening` | `POST /openings/{openingId}/withdrawals` |
| `makeOffer` | `GET /openings/{openingId}/candidates`, `POST /openings/{openingId}/offers` |
| `respondOffer` | `GET /offers/{offerId}`, `POST /offers/{offerId}/responses` |
| `submitMove` | `POST /moves/{moveId}/submit`, `POST /moves/{moveId}/execution-instructions` |
| `markUnknown`, `confirmMove`, `rejectMove` | `POST /moves/{moveId}/reconciliations` (`unknown`, `confirmed`, `not_applied` or `conflict`) |
| `recordCall` | `POST /moves/{moveId}/patient-contact`, `POST /moves/{moveId}/patient-contact/{attemptId}/outcomes` |
| `publishList`, `recheckSource` | `POST /imports`, `GET /sources` |
| `resolveException` | `GET /sources/{sourceId}/issues`, `POST /sources/{sourceId}/issues/{issueId}/actions` |
| `linkLedger`, `reconcile`, `queryEntry` | `POST /sources/{sourceId}/outcome-observations`, `GET`/`POST /cases/{caseId}/outcomes` |
| `setDisposition` | `GET`/`POST /moves/{moveId}/slot-dispositions` |
| Reserve list | `GET`/`POST /cases/{caseId}/reserve-permissions` |
| Reports | `POST /reports/cohorts`, `POST /reports/sessions`, `GET /reports/sessions` |

The staff API has no routes yet for these, so they stay local until it does:

- the manager's duty roster and handover note (`setDuty`, `setHandover`)
- reviews of out-of-order offers (`reviewOverride`)
- member grants, suspensions and invites (`setGrants`, `setMemberStatus`, `invite`)
- the audit log and connector status
- the checklist ticks (`toggleOpeningCheck`, `toggleMoveCheck`), which become the references sent with the command

Remove the `sessionStorage` persistence in `StoreProvider` before real records flow through it.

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

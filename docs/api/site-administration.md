# Site administration, duty and staff email

These routes run the site rather than a case: who belongs to it, who is on duty, and the email the service sends staff. Paths leave out the `/v1/facilities/{facility}` prefix. The [API conventions](README.md#conventions) apply.

## Manage site membership

A site administrator holds `manage_membership`. `GET /members` returns each member's `roles`, `capabilities`, `status` and `lastActive`, the open `invitations`, the `practices`, the assignable `roles` and the caller's `selfId`.

Send `POST /members/{staffId}/actions` with an `Idempotency-Key` and one action: `{"action": "assign_role", "role": "theatre_clerk"}` (add `practiceId` for `funding_liaison`), `remove_role`, `suspend`, `restore`, or `{"action": "save_profile", "name": "...", "email": "..."}`. A role assigns its standard capability bundle. Suspending revokes the member's sessions. Nobody can change their own membership: that returns `403 own_membership`.

Send `POST /invitations` with `email`, `name` and `role` to invite someone. The service emails them a sign-in link. An address that already belongs to a member returns `409`. The invitation is accepted when that person first signs in through the hospital identity provider and the provider reports the same email as verified. It expires after 14 days. `POST /invitations/{invitationId}/withdrawals` withdraws it. Recover receipts with `manage_member`, `invite_member` or `withdraw_invitation`.

`GET /audit` requires `view_audit` and lists the newest audit rows first. Pass `limit` (default 100, maximum 200) and the reply's `nextCursor` as `cursor` to read further back.

## Keep the duty roster and handover

`GET /duty` returns the current `roster`, the latest `handover` note, the active `staff`, the `dutyCodes` and `canManage`. Anyone with `view_worklist` or a duty grant can read it. With `manage_duty`, `POST /duty` assigns `dutyCode` (`duty_coordinator`, `clinical_lead`, `theatre_lead` or `booker_on_call`) to `staffId` `until` a time in the next 14 days.

`POST /handover` saves a new note revision from `body` (up to 4000 characters) and `baseRevision`, the revision the writer started from. If someone saved first, the reply is `412 version_changed`. Read the note again before saving. Recover receipts with `assign_duty` or `save_handover`.

## Staff email

Commands that need to tell someone save the message in the outbox in the same transaction. A worker in the staff process sends it afterwards and retries with backoff. Invitations go out once. Work notices go to people with an email in their profile who have new assigned work since their last notice, at most one per sweep. No message includes patient details. Configure delivery in [facility setup](../facility-setup.md#send-staff-email).

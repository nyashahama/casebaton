# 15 Background workers, file pipelines, journal and email

`casebaton-staff` runs **three concurrent background worker loops** inside the single
facility binary (`cmd/casebaton-staff/main.go`, `mail.go`), sharing the same PostgreSQL
pool (`casebaton_app`) and stopping cleanly on `SIGINT`/`SIGTERM` after the HTTP server
drains. Every worker sets `app.facility` per transaction via `core.BeginFacility` and uses
`FOR UPDATE SKIP LOCKED` or PostgreSQL advisory locks so multi-instance execution stays
safe.

## 1. Authoritative worker catalog

| Worker loop | Entry function | Schedule / Poll | Tx timeout | Concurrency & Locking | Crash / Retry behaviour |
| --- | --- | --- | --- | --- | --- |
| **List import worker** (`work`) | `sources.ProcessNextImport` | Immediate while work exists; `300 ms` idle; `2 s` on error | Inherited `ctx` | `FOR UPDATE OF roster_import SKIP LOCKED` (1 row/tx) → `lock_import_session()` → `lock_import_links()` → `operative_case ORDER BY id FOR UPDATE` | Failed tx rolls back leaving `state = 'received'` + raw CSV in `roster_upload`; next tick or restart resumes cleanly. Paused site (`imports_enabled = false`) returns idle without rejecting |
| **Offer expiry worker** (`expireOffers`) | `offers.ExpireDueOffers` | `1 s` ticker (`time.NewTicker`) | `5 s` per sweep | `WHERE state='open' AND expires_at <= statement_timestamp() ORDER BY expires_at,id LIMIT 20 FOR UPDATE SKIP LOCKED` | Logs error type only and retries next second; missing `urn:casebaton:service/offer-expiry` principal fails the audit insert and rolls back keeping all claims intact |
| **Work notice sweeper** (`sendEmail`) | `outbox.QueueWorkNotices` | Every `> 1 min` | `10 s` per sweep | `pg_advisory_xact_lock(hashtextextended('work-notices:' \|\| facility, 0))` | Scans active `staff_profile` rows with `email IS NOT NULL` for `task_revision.recorded_at > work_noticed_until` by a different actor on open tasks; queues `email.work_waiting` + advances `work_noticed_until` in one tx |
| **Email delivery worker** (`sendEmail`) | `outbox.DeliverNextEmail` | Immediate while sending; `5 s` idle or on error | `30 s` SMTP send; `10 s` `WithoutCancel` finish tx | Expires stale `leased` rows (`lease_until < clock_timestamp()`) marking open `delivery_attempt` `'ambiguous'`; leases 1 pending `email.%` row (`FOR UPDATE SKIP LOCKED`, **2-min lease** under `urn:casebaton:service/notifier`) | On error: records `delivery_attempt` `'failed'` + sanitized `result_ref`; requeues with quadratic backoff `available_at = now() + (attempt^2) minutes` (`1, 4, 9, 16, 25, 36, 49 min`); on **8th failure** (`maxEmailAttempts = 8`), transitions `outbox_event.state = 'quarantined'` |

*(Note: when neither `CASEBATON_SMTP_ADDR` nor `-mail-dir` is configured, `sendEmail` does
not start, logging `"staff email is not configured; invitations and notices wait in the
outbox"` while `outbox_event` rows wait safely in PostgreSQL.)*

## 2. CSV and manifest validation pipeline (`sources/import_input.go`, `import_worker.go`)

### HTTP admission (`POST /imports`)
- Requires `Content-Type: multipart/form-data`, outer cap `8 KiB + 2 MiB + 32 KiB`,
  exactly two parts (`manifest` ≤ `8 KiB`, `roster` ≤ `2 MiB` / `2,097,152` B), zero
  `Content-Transfer-Encoding`, zero extra/duplicate parts (`413 upload_too_large` on size
  breach).
- `ParseImportManifest` enforces exact 13 scalar JSON keys (no duplicates, no nulls, no
  unknown fields): `schemaVersion == 1`, `kind == "full"`, valid `ValidKey` strings for
  `facilityId`/`source`/`epoch`/`sessionId`/`fileId`, `revision >= 1`, `rowCount` in
  `0..1000`, `windowStart < windowEnd` (explicit offsets), valid 64-hex `sha256`.
- Request idempotency digest = `sha256(normalizedManifestJSON || sha256(rosterBytes))`.
- Exact replay under a new `Idempotency-Key` with identical manifest & bytes shares the
  existing `importId`; reuse of `fileId` or `revision` with differing data creates a
  `rejected` import with `problem_code = 'source_conflict'` and opens a `source_issue`.

### Worker validation & complete `problem_code` catalog (`GET /imports/{import}`)

| `problem_code` | Stage | `record` / `field` | Trigger condition |
| --- | --- | --- | --- |
| `source_conflict` | HTTP admission | — | `fileId` or `revision` reused in `(epoch, session)` with different manifest or CSV bytes |
| `inactive_epoch` | Worker envelope | — | `source_epoch.active = false` |
| `older_revision` | Worker envelope | — | Published revision in same epoch `>= submittedRevision` (does NOT open `source_issue`) |
| `incorrect_session_window` | Worker envelope | — | `[windowStart, windowEnd) <> theatre_session.slot` |
| `invalid_extraction_time` | Worker envelope | — | `extractedAt > clock_timestamp()` |
| `digest_mismatch` | Worker envelope | — | `sha256(roster_upload.csv_bytes)` disagrees with `declared_file_sha256` |
| `invalid_encoding` | CSV parse | — | Raw CSV bytes are not valid UTF-8 |
| `invalid_header` | CSV parse | `1` | Leading blank line or header ≠ exact 11-column `ImportCSVHeader` |
| `invalid_csv` | CSV parse | `record` | Malformed CSV syntax, wrong column count, or blank line |
| `invalid_field` | CSV parse | `record`, col | Any cell fails `core.ValidKey` (empty, > 128 B, surrounding spaces, control chars) |
| `duplicate_booking` | CSV parse / link | `record`, `bookingId` | Same `bookingId` appears twice in one file |
| `invalid_interval` | CSV parse | `record`, `startsAt` / `endsAt` | Missing offset, `startsAt >= endsAt`, or interval outside `[windowStart, windowEnd)` |
| `invalid_side` | CSV parse | `record`, `side` | Not `'left'` or `'right'` |
| `invalid_state` | CSV parse | `record`, `state` | Not `'booked'`, `'cancelled'` or `'deferred'` |
| `row_count_mismatch` | CSV parse | — | Data rows > `1000` or `len(rows) != manifest.rowCount` |
| `unverified_link` | Identity match | `record`, `bookingId` / `caseId` / `patientId` | Latest `identity_link_revision` is missing, `disputed` or `retracted` |
| `identity_conflict` | Identity match / recheck | `record`, `bookingId` | `booking.case_id <> case.id` or `case.person_id <> person.id` |
| `booking_session_conflict` | Identity match / recheck | `record`, `bookingId` | Booking's current observation is `'booked'` in a different `theatre_session` |
| `invalid_resource` | Identity match | `record`, `roomId` / `surgeonId` | Room does not match session room or surgeon not in `facility_resource` |

**Never leaked:** errors expose ONLY `{code, record, field}`; raw CSV cell values never
appear in API replies or logs.

**Publication side effects (single transaction):** stages `source_observation` +
`booking_observation` rows, opens `source_issue('booking_clinical_mismatch')` +
`work_task('clinical_list_review')` where `(listed_procedure, listed_side) <> (case.procedure_code, case.side)`,
upserts `work_task('funding')` for `booked` rows, updates `roster_import.state = 'published'`
(trigger `finish_import()` opens `source_issue('missing_booking')` for vanished prior booked
rows, auto-resolves prior `invalid_interval` issues on full replacement, advances
`theatre_session.published_import_id` and `booking.current_observation_id`, which triggers
`operative_case.version` bumps and readiness/release task updates).

## 3. Independent booking effect journal protocol (`offers/booking_journal.go`, `recovery_journal.go`)

`DirectoryBookingJournal` implements both `BookingEffectJournal`, `ContactEffectJournal`,
and `recoveryJournal`:

1. **Startup validation (`OpenBookingJournal`):** requires absolute directory path, opens
   scoped handle via Go `os.OpenRoot(directory)` (preventing path traversal), verifies exact
   mode `0700`, and parses `generation` file (`int64 >= 1`). Fails startup if missing or
   misconfigured.
2. **Write-once marker creation (`markEffect`):**
   - Validates `facilityID` and `effectKey` against `UUIDPattern` and `kind ∈ {"booking","contact"}`.
   - Reads `generation`; rejects if `current != actor.RecoveryGeneration`.
   - Opens `{facilityID}-{effectKey}.{kind}` with `os.O_WRONLY | os.O_CREATE | os.O_EXCL`,
     mode `0600`. If `os.ErrExist`, returns `(name, fresh: false, nil)` — handler immediately
     falls back to `verify_hospital_record` / `verify_contact_record`.
   - Writes `<generation>\n`, calls `file.Sync()`, `file.Close()`, then opens `.` and calls
     `dir.Sync()`, `dir.Close()`. **Even a partial file is never unlinked**, so crashes
     always fail safe toward verification.
   - Re-reads `generation` after `dir.Sync()` to catch a concurrent restore bump.
3. **Post-restore enumeration (`markers`):** lists every `{facilityID}-{uuid}.{booking|contact}`
   regular file in the journal root; the filename alone proves a possible external effect
   for `POST /recovery/reviews`.

## 4. Transactional staff email contract (`internal/staff/outbox/email.go`)

Plain-text UTF-8 (`Content-Type: text/plain; charset=utf-8`, `Auto-Submitted: auto-generated`,
zero HTML tracking pixels, zero patient data):

| `event_type` | Subject | Body template (verbatim structure) |
| --- | --- | --- |
| `email.invitation` | `You're invited to CaseBaton at <facility>` | `Hello <name>, <inviter> has invited you to join CaseBaton at <facility> as <roleLabel>. Sign in with your hospital account at: <origin>/auth/login Use the account registered to <to>. The invitation expires in 14 days. If you weren't expecting this, you can ignore this email.` |
| `email.work_waiting` | `CaseBaton: <N> new item(s) of work for you` | `Hello <name>, <N> new item(s) of work have been assigned to you at <facility>. Open CaseBaton to see them: <origin>/ This email holds no patient details. Sign in to read the work.` |

**Transport (`SMTPMailer` vs `DirectoryMailer`):**
- `SMTPMailer`: `15 s` dial timeout; port `465` uses implicit TLS ≥ 1.2 (`ServerName: host`);
  any other port requires `STARTTLS` (TLS ≥ 1.2) unless host is `localhost` or loopback IP;
  optional `smtp.PlainAuth`.
- `DirectoryMailer` (rehearsal `-mail-dir .casebaton/mail`, verified mode `0700`): writes
  `<UTC timestamp>-<8-char rand>.eml` with mode `0600`.
- Error classifications stored in `delivery_attempt.result_ref` (never raw SMTP responses,
  which can echo addresses): `accepted`, `timeout`, `recipient`, `authentication`,
  `invalid_message`, `send_failed`.

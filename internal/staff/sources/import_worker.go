package sources

import (
	"bytes"
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/json"
	"errors"
	"time"

	"github.com/nyashahama/casebaton/internal/staff/core"
)

type queuedImport struct {
	id, facility, source, epoch, session, submitter, owner, namespace string
	revision                                                          int64
	rowCount                                                          int
	extractedAt, start, end                                           time.Time
	declared, digest, raw                                             []byte
}

type matchedImportRow struct {
	Record    int
	Booking   string
	Case      string
	Person    string
	Room      string
	Surgeon   string
	Start     time.Time
	End       time.Time
	Procedure string
	Side      string
	State     string
}

// ProcessNextImport takes one durable job. A failed transaction leaves the file ready to retry.
func ProcessNextImport(ctx context.Context, db *sql.DB, facilityID string) (bool, error) {
	tx, err := core.BeginFacility(ctx, db, facilityID)
	if err != nil {
		return false, err
	}
	defer tx.Rollback()

	job := queuedImport{facility: facilityID}
	err = tx.QueryRowContext(ctx, `
		SELECT i.id,i.source_id,i.epoch_id,i.session_id,i.submitted_by,s.owner_id,s.namespace,
		       i.revision,i.expected_rows,i.extracted_at,lower(i.coverage),upper(i.coverage),
		       i.declared_file_sha256,i.file_sha256,u.csv_bytes
		FROM roster_import i
		JOIN roster_upload u ON (u.facility_id,u.import_id) = (i.facility_id,i.id)
		JOIN source_system s ON (s.facility_id,s.id) = (i.facility_id,i.source_id)
		WHERE i.facility_id = $1 AND i.state = 'received'
		ORDER BY i.received_at,i.id LIMIT 1 FOR UPDATE OF i SKIP LOCKED
	`, facilityID).Scan(&job.id, &job.source, &job.epoch, &job.session, &job.submitter, &job.owner, &job.namespace,
		&job.revision, &job.rowCount, &job.extractedAt, &job.start, &job.end, &job.declared, &job.digest, &job.raw)
	if errors.Is(err, sql.ErrNoRows) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	if _, err := tx.ExecContext(ctx, "SELECT require_site_action($1, 'import')", facilityID); err != nil {
		if core.IsSQLState(err, "23514") {
			// A pause leaves the accepted file pending until this site resumes.
			return false, nil
		}
		return false, err
	}
	if _, err := tx.ExecContext(ctx, "SELECT lock_import_session($1, $2)", facilityID, job.session); err != nil {
		return false, err
	}

	matched, issue, err := validateQueuedImport(ctx, tx, job)
	if err != nil {
		return false, err
	}
	if issue != nil {
		err = rejectQueuedImport(ctx, tx, job, *issue)
	} else {
		err = publishQueuedImport(ctx, tx, job, matched)
	}
	if err != nil {
		return false, err
	}
	return true, tx.Commit()
}

func validateQueuedImport(ctx context.Context, tx *sql.Tx, job queuedImport) ([]matchedImportRow, *importProblem, error) {
	var active, older, scopeMatches, extractionValid bool
	err := tx.QueryRowContext(ctx, `
		SELECT e.active, coalesce(p.epoch_id = e.id AND p.revision >= $4,false),
		       s.slot = tstzrange($5,$6,'[)'), $7::timestamptz <= clock_timestamp()
		FROM theatre_session s
		JOIN source_epoch e ON (e.facility_id,e.source_id,e.id) = (s.facility_id,s.source_id,$3)
		LEFT JOIN roster_import p ON (p.facility_id,p.id) = (s.facility_id,s.published_import_id)
		WHERE (s.facility_id,s.id) = ($1,$2)
	`, job.facility, job.session, job.epoch, job.revision, job.start, job.end, job.extractedAt).
		Scan(&active, &older, &scopeMatches, &extractionValid)
	if err != nil {
		return nil, nil, err
	}
	actual := sha256.Sum256(job.raw)
	switch {
	case !active:
		return nil, &importProblem{Code: "inactive_epoch"}, nil
	case older:
		return nil, &importProblem{Code: "older_revision"}, nil
	case !scopeMatches:
		return nil, &importProblem{Code: "incorrect_session_window"}, nil
	case !extractionValid:
		return nil, &importProblem{Code: "invalid_extraction_time"}, nil
	case !bytes.Equal(actual[:], job.digest) || !bytes.Equal(actual[:], job.declared):
		return nil, &importProblem{Code: "digest_mismatch"}, nil
	}
	rows, issue := ParseImportRows(job.raw, importManifest{
		RowCount: job.rowCount, WindowStart: core.Instant{Time: job.start}, WindowEnd: core.Instant{Time: job.end},
	})
	if issue != nil {
		// A fully identified bad row needs a booking hold. Otherwise hold the session.
		if issue.candidate != nil {
			linked, _, err := matchImportRows(ctx, tx, job, []importRow{*issue.candidate})
			if err != nil {
				return nil, nil, err
			}
			if len(linked) == 1 {
				issue.bookingID = linked[0].Booking
			}
		}
		return nil, issue, nil
	}
	matched, issue, err := matchImportRows(ctx, tx, job, rows)
	if err != nil || issue != nil || len(matched) == 0 {
		return matched, issue, err
	}
	if issue, err := lockImportedCases(ctx, tx, job, matched); issue != nil || err != nil {
		return nil, issue, err
	}
	return matched, nil, nil
}

// Use the latest review of each key. A newer dispute hides the old verified link.
func matchImportRows(ctx context.Context, tx *sql.Tx, job queuedImport, rows []importRow) ([]matchedImportRow, *importProblem, error) {
	encoded, err := json.Marshal(rows)
	if err != nil {
		return nil, nil, err
	}
	if _, err := tx.ExecContext(ctx, "SELECT lock_import_links($1,$2,$3,$4::jsonb)",
		job.facility, job.epoch, job.namespace, encoded); err != nil {
		return nil, nil, err
	}
	result, err := tx.QueryContext(ctx, `
		WITH incoming AS (
			SELECT * FROM jsonb_to_recordset($5::jsonb)
			AS v("Record" integer,"Booking" text,"Case" text,"Issuer" text,"Person" text,"Room" text,"Surgeon" text)
		)
		SELECT i."Record", b.id, c.id, patient.person_id, room.id, surgeon.id,
		       b.case_id = c.id AND c.person_id = patient.person_id,
		       coalesce(prior.disposition = 'booked' AND prior.session_id <> s.id,false)
		FROM incoming i
		JOIN theatre_session s ON (s.facility_id,s.id) = ($1,$4)
		LEFT JOIN LATERAL (
			SELECT r.case_id FROM source_entity e
			JOIN identity_link_revision r ON (r.facility_id,r.entity_id) = (e.facility_id,e.id)
			WHERE (e.facility_id,e.epoch_id,e.entity_kind,e.issuer,e.external_key) = ($1,$2,'case',$3,i."Case")
			ORDER BY r.revision DESC LIMIT 1
		) episode ON true
		LEFT JOIN LATERAL (
			SELECT r.booking_id FROM source_entity e
			JOIN identity_link_revision r ON (r.facility_id,r.entity_id) = (e.facility_id,e.id)
			WHERE (e.facility_id,e.epoch_id,e.entity_kind,e.issuer,e.external_key) = ($1,$2,'booking',$3,i."Booking")
			ORDER BY r.revision DESC LIMIT 1
		) appointment ON true
		LEFT JOIN LATERAL (
			SELECT r.person_id FROM source_entity e
			JOIN identity_link_revision r ON (r.facility_id,r.entity_id) = (e.facility_id,e.id)
			WHERE (e.facility_id,e.epoch_id,e.entity_kind,e.issuer,e.external_key) = ($1,$2,'patient',i."Issuer",i."Person")
			ORDER BY r.revision DESC LIMIT 1
		) patient ON true
		LEFT JOIN operative_case c ON (c.facility_id,c.id) = ($1,episode.case_id)
		LEFT JOIN booking b ON (b.facility_id,b.id) = ($1,appointment.booking_id)
		LEFT JOIN booking_observation prior ON (prior.facility_id,prior.id) = (b.facility_id,b.current_observation_id)
		LEFT JOIN facility_resource room ON (room.facility_id,room.id,room.resource_kind,room.source_ref) =
		    ($1,s.room_id,'room',i."Room")
		LEFT JOIN facility_resource surgeon ON (surgeon.facility_id,surgeon.resource_kind,surgeon.source_ref) =
		    ($1,'surgeon',i."Surgeon")
		ORDER BY i."Record"
	`, job.facility, job.epoch, job.namespace, job.session, encoded)
	if err != nil {
		return nil, nil, err
	}
	defer result.Close()

	matched := make([]matchedImportRow, 0, len(rows))
	used := make(map[string]bool, len(rows))
	for result.Next() {
		var record int
		var bookingID, caseID, patientID, roomID, surgeonID sql.NullString
		var coherent sql.NullBool
		var sessionConflict bool
		if err := result.Scan(&record, &bookingID, &caseID, &patientID, &roomID, &surgeonID, &coherent, &sessionConflict); err != nil {
			return nil, nil, err
		}
		issue := importProblem{Record: record}
		switch {
		case !bookingID.Valid:
			issue.Code, issue.Field = "unverified_link", "bookingId"
		case !caseID.Valid:
			issue.Code, issue.Field = "unverified_link", "caseId"
		case !patientID.Valid:
			issue.Code, issue.Field = "unverified_link", "patientId"
		case !coherent.Bool:
			issue.Code, issue.Field = "identity_conflict", "bookingId"
		case sessionConflict:
			issue.Code, issue.Field = "booking_session_conflict", "bookingId"
		case !roomID.Valid:
			issue.Code, issue.Field = "invalid_resource", "roomId"
		case !surgeonID.Valid:
			issue.Code, issue.Field = "invalid_resource", "surgeonId"
		case used[bookingID.String]:
			issue.Code, issue.Field = "duplicate_booking", "bookingId"
		}
		if issue.Code != "" {
			return nil, &issue, nil
		}
		used[bookingID.String] = true
		row := rows[len(matched)]
		matched = append(matched, matchedImportRow{
			Record: record, Booking: bookingID.String, Case: caseID.String, Person: patientID.String, Room: roomID.String,
			Surgeon: surgeonID.String, Start: row.Start, End: row.End, Procedure: row.Procedure,
			Side: row.Side, State: row.State,
		})
	}
	return matched, nil, result.Err()
}

// Hold case versions in stable order, then recheck any case or booking that moved while we waited.
func lockImportedCases(ctx context.Context, tx *sql.Tx, job queuedImport, matched []matchedImportRow) (*importProblem, error) {
	encoded, err := json.Marshal(matched)
	if err != nil {
		return nil, err
	}
	if _, err := tx.ExecContext(ctx, `
		SELECT c.id FROM operative_case c WHERE c.facility_id = $1 AND c.id IN (
			SELECT "Case" FROM jsonb_to_recordset($2::jsonb) AS i("Case" uuid)
		) ORDER BY c.id FOR UPDATE
	`, job.facility, encoded); err != nil {
		return nil, err
	}
	var issue importProblem
	err = tx.QueryRowContext(ctx, `
		SELECT i."Record", CASE WHEN c.person_id <> i."Person" OR b.case_id <> i."Case"
		       THEN 'identity_conflict' ELSE 'booking_session_conflict' END
		FROM jsonb_to_recordset($3::jsonb) AS i("Record" integer,"Booking" uuid,"Case" uuid,"Person" uuid)
		JOIN operative_case c ON (c.facility_id,c.id) = ($1,i."Case")
		JOIN booking b ON (b.facility_id,b.id) = ($1,i."Booking")
		LEFT JOIN booking_observation prior ON (prior.facility_id,prior.id) = (b.facility_id,b.current_observation_id)
		WHERE c.person_id <> i."Person" OR b.case_id <> i."Case"
		   OR (prior.disposition = 'booked' AND prior.session_id <> $2)
		ORDER BY i."Record" LIMIT 1
	`, job.facility, job.session, encoded).Scan(&issue.Record, &issue.Code)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	issue.Field = "bookingId"
	return &issue, nil
}

func rejectQueuedImport(ctx context.Context, tx *sql.Tx, job queuedImport, issue importProblem) error {
	if _, err := tx.ExecContext(ctx, `
		UPDATE roster_import SET state = 'rejected', problem_code = $3,
		    problem_record = NULLIF($4,0), problem_field = NULLIF($5,'')
		WHERE (facility_id,id) = ($1,$2)
	`, job.facility, job.id, issue.Code, issue.Record, issue.Field); err != nil {
		return err
	}
	if issue.bookingID != "" {
		if _, err := tx.ExecContext(ctx, `
			UPDATE source_issue SET booking_id = $3
			WHERE (facility_id,import_id) = ($1,$2) AND booking_id IS NULL
		`, job.facility, job.id, issue.bookingID); err != nil {
			return err
		}
	}
	return auditImport(ctx, tx, job.facility, job.submitter, job.id, "validate", "rejected", "")
}

// Publish the observations, work tasks, audit, and final state in one commit.
func publishQueuedImport(ctx context.Context, tx *sql.Tx, job queuedImport, matched []matchedImportRow) error {
	if len(matched) != 0 {
		if err := stageImportedBookings(ctx, tx, job, matched); err != nil {
			return err
		}
		if err := prepareImportedTasks(ctx, tx, job); err != nil {
			return err
		}
	}
	if _, err := tx.ExecContext(ctx, `
		UPDATE roster_import SET state = 'published' WHERE (facility_id,id) = ($1,$2)
	`, job.facility, job.id); err != nil {
		return err
	}
	return auditImport(ctx, tx, job.facility, job.submitter, job.id, "publish", "published", "")
}

func stageImportedBookings(ctx context.Context, tx *sql.Tx, job queuedImport, matched []matchedImportRow) error {
	raw, err := json.Marshal(matched)
	if err != nil {
		return err
	}
	// One source observation identifies the exact accepted file for the whole session.
	_, err = tx.ExecContext(ctx, `
		WITH evidence AS (
			INSERT INTO source_observation
				(facility_id,epoch_id,observation_kind,source_locator,event_key,native_revision,digest,observed_at,observed_by)
			VALUES ($1,$2,'roster_import','roster/' || $3::text,'roster_import/' || $3::text,$4::bigint::text,$5,$6,$7)
			RETURNING id
		)
		INSERT INTO booking_observation
			(facility_id,booking_id,case_id,session_id,source_observation_id,import_id,record_number,
			 room_id,surgeon_id,slot,listed_procedure,listed_side,disposition)
		SELECT $1,i."Booking",i."Case",$8,evidence.id,$3::text::uuid,i."Record",
		       i."Room",i."Surgeon",tstzrange(i."Start",i."End",'[)'),i."Procedure",i."Side",i."State"
		FROM evidence CROSS JOIN jsonb_to_recordset($9::jsonb)
			AS i("Record" integer,"Booking" uuid,"Case" uuid,"Room" uuid,"Surgeon" uuid,"Start" timestamptz,
			     "End" timestamptz,"Procedure" text,"Side" text,"State" text)
	`, job.facility, job.epoch, job.id, job.revision, job.digest, job.extractedAt, job.submitter, job.session, raw)
	return err
}

func prepareImportedTasks(ctx context.Context, tx *sql.Tx, job queuedImport) error {
	if _, err := tx.ExecContext(ctx, `
		INSERT INTO source_issue (facility_id,session_id,import_id,booking_id,reason,owner_id)
		SELECT o.facility_id,o.session_id,o.import_id,o.booking_id,'booking_clinical_mismatch',$3
		FROM booking_observation o JOIN operative_case c ON (c.facility_id,c.id) = (o.facility_id,o.case_id)
		WHERE (o.facility_id,o.import_id) = ($1,$2)
		  AND (o.listed_procedure,o.listed_side) <> (c.procedure_code,c.side)
	`, job.facility, job.id, job.owner); err != nil {
		return err
	}
	// Keep the same task and owner on recurrence, with the previous confirmation in task history.
	_, err := tx.ExecContext(ctx, `
		INSERT INTO work_task
			(facility_id,case_id,requirement_kind,context_kind,booking_id,owner_staff_id,owner_role,
			 due_at,changed_by,reason,escalation_owner_id)
		SELECT o.facility_id,o.case_id,t.kind,'booking',o.booking_id,
		       CASE t.kind WHEN 'funding' THEN liaison.staff_id
		                   WHEN 'clinical_list_review' THEN c.clinical_owner_id ELSE $4::uuid END,
		       CASE WHEN t.kind = 'funding' AND liaison.staff_id IS NULL THEN 'funding_liaison' END,
		       CASE WHEN t.kind = 'funding' THEN lower(o.slot) ELSE clock_timestamp() END,
		       $3,'published roster', $4
		FROM booking_observation o JOIN operative_case c ON (c.facility_id,c.id) = (o.facility_id,o.case_id)
		CROSS JOIN LATERAL (
			SELECT 'funding' AS kind WHERE o.disposition = 'booked'
			UNION ALL SELECT 'clinical_list_review' WHERE (o.listed_procedure,o.listed_side) <> (c.procedure_code,c.side)
		) t
		LEFT JOIN LATERAL (
			SELECT a.staff_id FROM case_assignment a
			JOIN staff s ON (s.facility_id,s.id) = (a.facility_id,a.staff_id)
			WHERE (a.facility_id,a.case_id,a.duty) = (o.facility_id,o.case_id,'funding')
			  AND a.ended_at IS NULL AND a.assigned_at <= clock_timestamp() AND s.inactive_at IS NULL
			ORDER BY a.assigned_at,a.id LIMIT 1
		) liaison ON true
		WHERE (o.facility_id,o.import_id) = ($1,$2)
		ON CONFLICT (facility_id,case_id,requirement_kind,context_kind,context_id) DO UPDATE SET
		    state='open',evidence_id=NULL,due_at=excluded.due_at,changed_by=excluded.changed_by,
		    reason='clinical mismatch in published roster'
		WHERE excluded.requirement_kind='clinical_list_review' AND work_task.state='resolved'
	`, job.facility, job.id, job.submitter, job.owner)
	return err
}

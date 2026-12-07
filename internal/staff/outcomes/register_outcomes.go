package outcomes

import (
	"database/sql"
	"errors"
	"net/http"

	"github.com/nyashahama/casebaton/internal/staff/core"
	"github.com/nyashahama/casebaton/internal/staff/sources"
)

func appendRegisterOutcome(r *http.Request, tx *sql.Tx, a core.Actor, caseID string, in registerOutcomeInput) (core.CommandResult, error) {
	var result core.CommandResult
	epoch, namespace, observed, err := readOutcomeSource(r, tx, a, in.SourceObservationID, sources.RegisterWitnessKind)
	if err != nil {
		return result, err
	}
	if in.HappenedAt.After(observed) {
		return result, core.Problem(http.StatusUnprocessableEntity, "event_after_observation")
	}
	ctx := r.Context()
	var sessionMatches, bookingMatches bool
	err = tx.QueryRowContext(ctx, `
		SELECT EXISTS (
			SELECT FROM theatre_session WHERE (facility_id,id)=($1,$2)
			AND ($4 <> 'completed' OR slot @> $3::timestamptz)
		), $5='' OR EXISTS (
			SELECT FROM booking_observation
			WHERE (facility_id,booking_id,case_id,session_id)=($1,nullif($5,'')::uuid,$6,$2)
			AND (listed_procedure,listed_side)=($7,$8) AND disposition='booked'
		)
	`, a.FacilityID, in.SessionID, in.HappenedAt, in.Disposition, in.BookingID, caseID, in.ProcedureCode, in.Side).Scan(
		&sessionMatches, &bookingMatches)
	if err != nil {
		return result, err
	}
	if !sessionMatches || !bookingMatches {
		return result, core.Problem(http.StatusUnprocessableEntity, "outcome_evidence_mismatch")
	}

	var entryID string
	revision := 1
	if in.PreviousRevisionID == "" {
		err = tx.QueryRowContext(ctx, `
			INSERT INTO operative_register_entry (facility_id,case_id,epoch_id,register_namespace,operation_ref,linked_by_staff_id)
			VALUES ($1,$2,$3,$4,$5,$6) RETURNING id
		`, a.FacilityID, caseID, epoch, namespace, in.OperationRef, a.StaffID).Scan(&entryID)
	} else {
		previousCaseID := caseID
		if in.PreviousCaseID != "" {
			previousCaseID = in.PreviousCaseID
		}
		var latestID string
		err = tx.QueryRowContext(ctx, `
			SELECT e.id,r.id,r.revision+1 FROM operative_register_entry e
			CROSS JOIN LATERAL (
				SELECT id,revision,case_id FROM operative_register_revision r
				WHERE (r.facility_id,r.register_entry_id)=(e.facility_id,e.id)
				ORDER BY r.revision DESC LIMIT 1
			) r
			WHERE (e.facility_id,e.epoch_id,e.register_namespace,e.operation_ref,r.case_id)=($1,$2,$3,$4,$5)
		`, a.FacilityID, epoch, namespace, in.OperationRef, previousCaseID).Scan(&entryID, &latestID, &revision)
		if errors.Is(err, sql.ErrNoRows) || (err == nil && latestID != in.PreviousRevisionID) {
			return result, core.Problem(http.StatusPreconditionFailed, "register_revision_changed")
		}
	}
	if err != nil {
		return result, outcomeConstraint(err)
	}
	var revisionID string
	err = tx.QueryRowContext(ctx, `
		INSERT INTO operative_register_revision (facility_id,register_entry_id,case_id,revision,previous_id,
			source_observation_id,session_id,booking_id,move_id,procedure_code,side,case_correction_ref,disposition,happened_at,verified_by_staff_id)
		VALUES ($1,$2,$3,$4,nullif($5,'')::uuid,$6,$7,nullif($8,'')::uuid,nullif($9,'')::uuid,$10,$11,nullif($12,''),$13,$14,$15)
		RETURNING id
	`, a.FacilityID, entryID, caseID, revision, in.PreviousRevisionID, in.SourceObservationID, in.SessionID,
		in.BookingID, in.MoveID, in.ProcedureCode, in.Side, in.CaseCorrectionRef, in.Disposition, in.HappenedAt, a.StaffID).
		Scan(&revisionID)
	if err != nil {
		return result, outcomeConstraint(err)
	}
	return core.CommandResult{Target: revisionID, Body: map[string]any{
		"kind": "register", "registerEntryId": entryID, "registerRevisionId": revisionID,
		"revision": revision, "disposition": in.Disposition,
	}}, nil
}

package offers

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"net/http"
	"strings"
	"time"

	"github.com/nyashahama/casebaton/internal/staff/core"
)

type contactAttemptSummary struct {
	ID, Owner string
	Outcome   *string
}

func findContactAttempt(ctx context.Context, tx *sql.Tx, a core.Actor, m MoveRecord, attemptID string) (contactAttemptSummary, error) {
	var attempt contactAttemptSummary
	err := tx.QueryRowContext(ctx, `
		SELECT c.id,c.owner_staff_id,result.outcome
		FROM contact_attempt c LEFT JOIN LATERAL (
		    SELECT o.outcome FROM contact_outcome o WHERE (o.facility_id,o.attempt_id)=(c.facility_id,c.id)
		    ORDER BY o.recorded_at DESC,o.id DESC LIMIT 1
		) result ON true
		WHERE (c.facility_id,c.move_id) = ($1,$2) AND c.purpose='official_confirmation'
		  AND ($3::text='' OR c.id=nullif($3,'')::uuid)
		ORDER BY c.authorised_at DESC,c.id DESC LIMIT 1
	`, a.FacilityID, m.ID, attemptID).Scan(&attempt.ID, &attempt.Owner, &attempt.Outcome)
	if errors.Is(err, sql.ErrNoRows) {
		return attempt, nil
	}
	return attempt, err
}

func RecordPatientContact(r *http.Request, tx *sql.Tx, a core.Actor) (core.Reply, error) {
	var input struct {
		Outcome   string `json:"outcome"`
		ResultRef string `json:"resultRef"`
	}
	if err := core.ReadCommandBody(r, &input); err != nil {
		return core.Reply{}, err
	}
	input.ResultRef = strings.TrimSpace(input.ResultRef)
	switch input.Outcome {
	case "delivered", "not_reached", "wrong_recipient", "ambiguous", "cancelled":
	default:
		return core.Reply{}, core.Problem(http.StatusUnprocessableEntity, "contact_outcome_required")
	}
	if !core.ValidReference(input.ResultRef) {
		return core.Reply{}, core.Problem(http.StatusUnprocessableEntity, "contact_outcome_required")
	}
	id := strings.ToLower(r.PathValue("attempt"))
	if !core.UUIDPattern.MatchString(id) {
		return core.Reply{}, core.Problem(http.StatusNotFound, "not_found")
	}
	intent := struct {
		AttemptID string
		Input     any
	}{id, input}
	reply, err := RunMoveCommand(r, tx, a, RecordPatientContactOperation, intent, func(m MoveRecord, o OfferRecord) (core.CommandResult, error) {
		attempt, err := findContactAttempt(r.Context(), tx, a, m, id)
		if err != nil {
			return core.CommandResult{}, err
		}
		if attempt.ID == "" {
			return core.CommandResult{}, core.Problem(http.StatusNotFound, "not_found")
		}
		if err := checkContactWitness(r, tx, a, attempt.Owner); err != nil {
			return core.CommandResult{}, err
		}
		if attempt.Outcome != nil && (finalContactOutcome(*attempt.Outcome) || !finalContactOutcome(input.Outcome)) {
			return core.CommandResult{}, core.Problem(http.StatusConflict, "contact_outcome_already_recorded")
		}
		return saveContactOutcome(r.Context(), tx, a, m, o, attempt, input.Outcome, input.ResultRef)
	})
	if err != nil {
		return core.Reply{}, err
	}
	return verifyContactWitnessReceipt(r, tx, a, reply)
}

func checkContactWitness(r *http.Request, tx *sql.Tx, a core.Actor, owner string) error {
	if a.StaffID == owner {
		return nil
	}
	return core.RequireFacilityCommand(r, tx, a, supervisePatientContactOperation)
}

func verifyContactWitnessReceipt(r *http.Request, tx *sql.Tx, a core.Actor, reply core.Reply) (core.Reply, error) {
	var saved struct {
		AttemptOwner string `json:"attemptOwnerStaffId"`
	}
	if err := json.Unmarshal(reply.Body.(json.RawMessage), &saved); err != nil {
		return core.Reply{}, err
	}
	if err := checkContactWitness(r, tx, a, saved.AttemptOwner); err != nil {
		return core.Reply{}, err
	}
	return reply, nil
}

func ReadPatientContactOutcomeReceipt(r *http.Request, tx *sql.Tx, a core.Actor) (core.Reply, error) {
	reply, err := core.ReadCaseReceipt(r, tx, a, RecordPatientContactOperation)
	if err != nil {
		return core.Reply{}, err
	}
	return verifyContactWitnessReceipt(r, tx, a, reply)
}

func finalContactOutcome(outcome string) bool {
	return outcome == "delivered" || outcome == "cancelled"
}

func saveContactOutcome(ctx context.Context, tx *sql.Tx, a core.Actor, m MoveRecord, o OfferRecord, attempt contactAttemptSummary, outcome, ref string) (core.CommandResult, error) {
	body := moveCommandBody(m)
	body["attemptId"], body["attemptOwnerStaffId"], body["outcome"] = attempt.ID, attempt.Owner, outcome
	f, err := loadContactFacts(ctx, tx, a, m, o)
	if err != nil {
		return core.CommandResult{}, err
	}
	if finalContactOutcome(outcome) && f.blocker == "" {
		_, err = tx.ExecContext(ctx, `
			UPDATE work_task SET state='resolved',changed_by=$5,reason='final contact outcome recorded'
			WHERE (facility_id,case_id,opening_id,requirement_kind)=($1,$2,$3,$4)
			AND state IN ('open','in_progress','awaiting_evidence')
		`, a.FacilityID, m.CaseID, o.OpeningID, patientContactTaskKind, a.StaffID)
	} else {
		reason := f.blocker
		if reason == "" {
			reason = "review recorded contact outcome"
		}
		err = saveContactCallback(ctx, tx, a, m, o, body, reason)
	}
	if err != nil {
		return core.CommandResult{}, err
	}

	var outcomeID string
	err = tx.QueryRowContext(ctx, `
		INSERT INTO contact_outcome (facility_id,attempt_id,case_id,outcome,recorded_by_staff_id,result_ref,next_review_at,follow_up_task_id)
		VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
		ON CONFLICT (facility_id,attempt_id,result_ref) DO NOTHING RETURNING id
	`, a.FacilityID, attempt.ID, m.CaseID, outcome, a.StaffID, ref, body["nextReviewAt"], body["followUpTaskId"]).Scan(&outcomeID)
	if errors.Is(err, sql.ErrNoRows) {
		return core.CommandResult{}, core.Problem(http.StatusConflict, "contact_result_reference_reused")
	}
	body["outcomeId"] = outcomeID
	return core.CommandResult{Target: m.ID, Body: body}, err
}

func saveContactCallback(ctx context.Context, tx *sql.Tx, a core.Actor, m MoveRecord, o OfferRecord, body map[string]any, reason string) error {
	var id, owner string
	var due time.Time
	err := tx.QueryRowContext(ctx, `
		INSERT INTO work_task (facility_id,case_id,requirement_kind,context_kind,opening_id,owner_staff_id,due_at,changed_by,reason)
		VALUES ($1,$2,$3,'opening',$4,$5,clock_timestamp()+interval '30 minutes',$6,$7)
		ON CONFLICT (facility_id,case_id,requirement_kind,context_kind,context_id) DO UPDATE
		SET state=CASE WHEN work_task.state IN ('resolved','withdrawn') THEN 'open' ELSE work_task.state END,
		    changed_by=excluded.changed_by,
		    reason=CASE WHEN work_task.reason=$8 AND work_task.state IN ('open','in_progress','awaiting_evidence')
		                THEN work_task.reason ELSE excluded.reason END,
		    due_at=CASE WHEN work_task.state IN ('resolved','withdrawn') OR work_task.due_at <= clock_timestamp()
		                THEN excluded.due_at ELSE least(work_task.due_at,excluded.due_at) END
		RETURNING id,owner_staff_id,due_at
	`, a.FacilityID, m.CaseID, patientContactTaskKind, o.OpeningID, m.ownerID, a.StaffID, reason, verifyContactRecordReason).Scan(&id, &owner, &due)
	if err == nil {
		body["followUpTaskId"], body["ownerStaffId"], body["nextReviewAt"] = id, owner, due
	}
	return err
}

func readContactCallback(ctx context.Context, tx *sql.Tx, a core.Actor, m MoveRecord, o OfferRecord, body map[string]any) (bool, error) {
	var id string
	var owner *string
	var due time.Time
	var needsContactReview bool
	err := tx.QueryRowContext(ctx, `
		SELECT id,owner_staff_id,due_at,coalesce(reason=$5,false) FROM work_task
		WHERE (facility_id,case_id,opening_id,requirement_kind)=($1,$2,$3,$4)
		  AND state IN ('open','in_progress','awaiting_evidence')
	`, a.FacilityID, m.CaseID, o.OpeningID, patientContactTaskKind, verifyContactRecordReason).Scan(&id, &owner, &due, &needsContactReview)
	if errors.Is(err, sql.ErrNoRows) {
		return false, nil
	}
	if err == nil {
		body["followUpTaskId"], body["ownerStaffId"], body["nextReviewAt"] = id, owner, due
	}
	return needsContactReview, err
}

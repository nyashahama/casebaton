package offers

import (
	"context"
	"database/sql"
	"encoding/json"
	"net/http"
	"strings"
	"time"

	"github.com/nyashahama/casebaton/internal/staff/core"
)

const superviseMoveOperation = "supervise_booking_move"
const WithdrawPreparedMoveOperation = "withdraw_prepared_move"

func ReadMoveReconciliationReceipt(r *http.Request, tx *sql.Tx, a core.Actor) (core.Reply, error) {
	reply, err := core.ReadCaseReceipt(r, tx, a, ReconcileMoveOperation)
	if err != nil {
		return core.Reply{}, err
	}
	var saved struct {
		State string `json:"state"`
	}
	if err := json.Unmarshal(reply.Body.(json.RawMessage), &saved); err != nil {
		return core.Reply{}, err
	}
	if saved.State == "superseded" {
		if err := core.RequireFacilityCommand(r, tx, a, superviseMoveOperation); err != nil {
			return core.Reply{}, err
		}
	}
	return reply, nil
}

type moveReconciliation struct {
	Outcome          string        `json:"outcome"`
	Origin           *moveReadback `json:"origin,omitempty"`
	Destination      *moveReadback `json:"destination,omitempty"`
	FinalityRef      string        `json:"finalityRef,omitempty"`
	FinalArrangement *moveReadback `json:"finalArrangement,omitempty"`
}

func (input *moveReconciliation) valid() bool {
	input.FinalityRef = strings.TrimSpace(input.FinalityRef)
	for _, check := range []*moveReadback{input.Origin, input.Destination, input.FinalArrangement} {
		if check != nil && !check.valid() {
			return false
		}
	}
	switch input.Outcome {
	case "unknown", "conflict":
		return input.FinalityRef == "" && input.FinalArrangement == nil
	case "confirmed", "not_applied":
		return core.ValidReference(input.FinalityRef) && input.Origin != nil && input.Destination != nil && input.FinalArrangement == nil
	case "superseded":
		return core.ValidReference(input.FinalityRef) && input.Origin != nil && input.Destination != nil && input.FinalArrangement != nil &&
			(input.FinalArrangement.Disposition == "booked" || input.FinalArrangement.Disposition == "waiting")
	default:
		return false
	}
}

func ReconcileMove(r *http.Request, tx *sql.Tx, a core.Actor) (core.Reply, error) {
	// Check the special grant before a supervisor command can be written or replayed.
	if err := core.RequireFacilityCommand(r, tx, a, ReconcileMoveOperation); err != nil {
		return core.Reply{}, err
	}
	var input moveReconciliation
	if err := core.ReadCommandBody(r, &input); err != nil {
		return core.Reply{}, err
	}
	if !input.valid() {
		return core.Reply{}, core.Problem(http.StatusUnprocessableEntity, "move_readback_required")
	}
	if input.Outcome == "superseded" {
		if err := core.RequireFacilityCommand(r, tx, a, superviseMoveOperation); err != nil {
			return core.Reply{}, err
		}
	}
	return RunMoveCommand(r, tx, a, ReconcileMoveOperation, input, func(m MoveRecord, o OfferRecord) (core.CommandResult, error) {
		return recordMoveReconciliation(r.Context(), tx, a, m, o, input)
	})
}

func recordMoveReconciliation(ctx context.Context, tx *sql.Tx, a core.Actor, m MoveRecord, o OfferRecord, input moveReconciliation) (core.CommandResult, error) {
	var result core.CommandResult
	switch m.State {
	case "submitted", "unknown", "conflict":
	default:
		return result, core.Problem(http.StatusConflict, "move_not_pending")
	}
	if input.Outcome == "superseded" && m.State == "submitted" {
		return result, core.Problem(http.StatusConflict, "move_review_required")
	}

	origin, err := saveMoveReadback(ctx, tx, a, m, *m.expectedOrigin, false, input.Origin)
	if err != nil {
		return result, err
	}
	destination, err := saveMoveReadback(ctx, tx, a, m, *m.expectedDest, false, input.Destination)
	if err != nil {
		return result, err
	}
	alternative, err := saveMoveReadback(ctx, tx, a, m, *m.expectedOrigin, true, input.FinalArrangement)
	if err != nil {
		return result, err
	}

	var supervisor, patientTask, displacementTask *string
	var nextReview *time.Time
	var moveTask *string
	var openingWithdrawn bool
	if input.Outcome == "confirmed" {
		err := tx.QueryRowContext(ctx, "SELECT state='withdrawn' FROM opening WHERE (facility_id,id)=($1,$2)",
			a.FacilityID, o.OpeningID).Scan(&openingWithdrawn)
		if err != nil {
			return result, err
		}
	}
	unresolved := input.Outcome == "unknown" || input.Outcome == "conflict"
	if unresolved {
		task, due, err := openMoveTask(ctx, tx, a, m, o.OpeningID, "move_reconciliation", nil)
		if err != nil {
			return result, err
		}
		moveTask, nextReview = &task, &due
	} else {
		// Close the uncertainty task in the same commit that settles the move.
		if m.FollowUpTaskID != nil {
			_, err := tx.ExecContext(ctx, `
				UPDATE work_task SET state='resolved',changed_by=$3,reason='move reconciled'
				WHERE (facility_id,id)=($1,$2) AND requirement_kind='move_reconciliation'
			`, a.FacilityID, m.FollowUpTaskID, a.StaffID)
			if err != nil {
				return result, err
			}
		}
		if input.Outcome == "superseded" {
			supervisor = &a.StaffID
			task, due, err := openMoveTask(ctx, tx, a, m, o.OpeningID, "move_follow_up", nil)
			if err != nil {
				return result, err
			}
			patientTask, moveTask, nextReview = &task, &task, &due
			err = tx.QueryRowContext(ctx, `
				SELECT release.follow_up_task_id FROM opening n
				JOIN capacity_release release ON (release.facility_id,release.id)=(n.facility_id,n.release_id)
				WHERE (n.facility_id,n.id)=($1,$2)
			`, a.FacilityID, o.OpeningID).Scan(&displacementTask)
			if err != nil {
				return result, err
			}
		}
		if openingWithdrawn {
			reason := "opening_withdrawn"
			task, due, err := openMoveTask(ctx, tx, a, m, o.OpeningID, patientContactTaskKind, &reason)
			if err != nil {
				return result, err
			}
			patientTask, moveTask, nextReview = &task, &task, &due
		}
	}

	var reconciliationID string
	err = tx.QueryRowContext(ctx, `
		INSERT INTO move_reconciliation (facility_id,move_id,outcome,origin_endpoint_id,destination_endpoint_id,verified_by_staff_id,
		    finality_ref,final_arrangement_endpoint_id,supervisor_staff_id,patient_follow_up_task_id,displacement_follow_up_task_id,confirmation_suppressed)
		VALUES ($1,$2,$3,$4,$5,$6,nullif($7,''),$8,$9,$10,$11,$12) RETURNING id
	`, a.FacilityID, m.ID, input.Outcome, origin, destination, a.StaffID, input.FinalityRef, alternative,
		supervisor, patientTask, displacementTask, openingWithdrawn || input.Outcome == "superseded").Scan(&reconciliationID)
	if err != nil {
		return result, err
	}
	// PostgreSQL checks both current bookings before releasing any patient or theatre claim.
	err = tx.QueryRowContext(ctx, `
		UPDATE booking_move SET state=$3,version=version+1,reconciliation_id=$4,follow_up_task_id=$5
		WHERE (facility_id,id)=($1,$2) RETURNING state,version
	`, a.FacilityID, m.ID, input.Outcome, reconciliationID, moveTask).Scan(&m.State, &m.Version)
	if err != nil {
		return result, moveStateError(err, "move_readback_does_not_match")
	}
	result = core.CommandResult{Target: m.ID, Body: moveCommandBody(m)}
	result.Body["reconciliationId"] = reconciliationID
	if moveTask != nil {
		result.Body["followUpTaskId"] = *moveTask
		result.Body["nextReviewAt"] = nextReview
	}
	return result, nil
}

func openMoveTask(ctx context.Context, tx *sql.Tx, a core.Actor, m MoveRecord, openingID, kind string, reason *string) (string, time.Time, error) {
	var id string
	var due time.Time
	err := tx.QueryRowContext(ctx, `
		INSERT INTO work_task (facility_id,case_id,requirement_kind,context_kind,opening_id,owner_staff_id,due_at,changed_by,reason)
		VALUES ($1,$2,$3,'opening',$4,$5,clock_timestamp()+interval '30 minutes',$6,$7)
		ON CONFLICT (facility_id,case_id,requirement_kind,context_kind,context_id) DO UPDATE
		SET state=CASE WHEN work_task.state IN ('resolved','withdrawn') THEN 'open' ELSE work_task.state END,
		    changed_by=excluded.changed_by,reason=coalesce(excluded.reason,work_task.reason),
		    due_at=CASE WHEN work_task.state IN ('resolved','withdrawn') THEN excluded.due_at
		                ELSE least(work_task.due_at,excluded.due_at) END
		RETURNING id,due_at
	`, a.FacilityID, m.CaseID, kind, openingID, m.ownerID, a.StaffID, reason).Scan(&id, &due)
	return id, due, err
}

func WithdrawPreparedMove(r *http.Request, tx *sql.Tx, a core.Actor) (core.Reply, error) {
	var input struct {
		Reason string `json:"reason"`
	}
	if err := core.ReadCommandBody(r, &input); err != nil {
		return core.Reply{}, err
	}
	input.Reason = strings.TrimSpace(input.Reason)
	if !core.ValidReference(input.Reason) {
		return core.Reply{}, core.Problem(http.StatusUnprocessableEntity, "withdrawal_reason_required")
	}
	return RunMoveCommand(r, tx, a, WithdrawPreparedMoveOperation, input, func(m MoveRecord, o OfferRecord) (core.CommandResult, error) {
		// A submitted move could already have reached the hospital. Send it through readback.
		if m.State != "prepared" {
			return core.CommandResult{}, core.Problem(http.StatusConflict, "move_not_prepared")
		}
		ctx := r.Context()
		task, due, err := deferMoveForReview(ctx, tx, a, &m, o.OpeningID, input.Reason)
		if err != nil {
			return core.CommandResult{}, err
		}
		body := moveCommandBody(m)
		body["followUpTaskId"], body["nextReviewAt"] = task, due
		return core.CommandResult{Target: m.ID, Body: body}, nil
	})
}

// A prepared move can be withdrawn. Once submitted, keep its state and claims until readback.
func deferMoveForReview(ctx context.Context, tx *sql.Tx, a core.Actor, m *MoveRecord, openingID, reason string) (string, time.Time, error) {
	state, kind := m.State, "move_reconciliation"
	if state == "prepared" {
		state, kind = "withdrawn", "move_withdrawal_follow_up"
	}
	task, due, err := openMoveTask(ctx, tx, a, *m, openingID, kind, &reason)
	if err != nil {
		return "", time.Time{}, err
	}
	err = tx.QueryRowContext(ctx, `
		UPDATE booking_move SET state=$3,version=version+1,follow_up_task_id=$4
		WHERE (facility_id,id)=($1,$2) RETURNING state,version
	`, a.FacilityID, m.ID, state, task).Scan(&m.State, &m.Version)
	return task, due, err
}

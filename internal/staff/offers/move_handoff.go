package offers

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"net/http"
	"time"

	"github.com/nyashahama/casebaton/internal/staff/core"
)

const IssueMoveOperation = "issue_booking_instruction"

type oneTimeMoveInstruction struct {
	HandoffID   string          `json:"handoffId"`
	UsableUntil time.Time       `json:"usableUntil"`
	Endpoints   json.RawMessage `json:"endpoints"`
}

func (e Effects) IssueMoveInstruction(r *http.Request, tx *sql.Tx, a core.Actor) (core.Reply, error) {
	var input struct{}
	if err := core.ReadCommandBody(r, &input); err != nil {
		return core.Reply{}, err
	}
	var instruction *oneTimeMoveInstruction
	reply, err := RunMoveCommand(r, tx, a, IssueMoveOperation, input, func(m MoveRecord, o OfferRecord) (core.CommandResult, error) {
		saved := core.CommandResult{Target: m.ID, Body: moveCommandBody(m)}
		saved.Body["instructionStatus"] = "verify_hospital_record"
		var err error
		instruction, err = e.tryMoveHandoff(r, tx, a, m, o)
		return saved, err
	})
	if err != nil || instruction == nil {
		return reply, err
	}

	// The receipt always says to verify. Only the newly committed response gets the instruction.
	var first map[string]any
	if err := json.Unmarshal(reply.Body.(json.RawMessage), &first); err != nil {
		return core.Reply{}, err
	}
	first["instructionStatus"] = "issued"
	first["instruction"] = instruction
	reply.Body = first
	return reply, nil
}

func (e Effects) tryMoveHandoff(r *http.Request, tx *sql.Tx, a core.Actor, m MoveRecord, o OfferRecord) (*oneTimeMoveInstruction, error) {
	ctx := r.Context()
	if a.EffectsFenced || m.State != "submitted" || m.executorID == nil || *m.executorID != a.StaffID || e.Journal == nil {
		return nil, nil
	}
	var attempt string
	var alreadyIssued bool
	err := tx.QueryRowContext(ctx, `
		SELECT a.id,EXISTS (SELECT FROM move_handoff h WHERE (h.facility_id,h.attempt_id)=(a.facility_id,a.id))
		FROM move_attempt a WHERE (a.facility_id,a.move_id)=($1,$2)
	`, a.FacilityID, m.ID).Scan(&attempt, &alreadyIssued)
	if err != nil || alreadyIssued {
		return nil, err
	}
	if err := validateHandoff(ctx, tx, a, m, o); err != nil {
		return nil, err
	}
	if _, err := readInstruction(ctx, tx, a, m, o); err != nil {
		return nil, err
	}
	// A marker may already exist even when the database lost the handoff.
	ref, fresh, err := e.Journal.MarkBooking(ctx, a.FacilityID, m.OperationKey, a.RecoveryGeneration)
	if err != nil || !fresh {
		return nil, nil
	}
	if err := core.RequireFacilityCommand(r, tx, a, IssueMoveOperation); err != nil {
		return nil, err
	}
	if err := validateHandoff(ctx, tx, a, m, o); err != nil {
		return nil, err
	}

	instruction, err := readInstruction(ctx, tx, a, m, o)
	if err != nil {
		return nil, err
	}
	if _, err := tx.ExecContext(ctx, `
		INSERT INTO effect_marker_reference (facility_id,effect_key,effect_kind,recovery_generation,executor_staff_id,journal_reference)
		VALUES ($1,$2,'booking',$3,$4,$5)
	`, a.FacilityID, m.OperationKey, a.RecoveryGeneration, a.StaffID, ref); err != nil {
		return nil, err
	}
	err = tx.QueryRowContext(ctx, `
		INSERT INTO move_handoff (facility_id,attempt_id,operation_key,executor_staff_id,recovery_generation,usable_until)
		VALUES ($1,$2,$3,$4,$5,$6) RETURNING id
	`, a.FacilityID, attempt, m.OperationKey, a.StaffID, a.RecoveryGeneration, instruction.UsableUntil).Scan(&instruction.HandoffID)
	return instruction, moveStateError(err, "move_instruction_expired")
}

func validateHandoff(ctx context.Context, tx *sql.Tx, a core.Actor, m MoveRecord, o OfferRecord) error {
	if err := requireStaffBooking(ctx, tx, a); err != nil {
		return err
	}
	policy, candidate, err := moveEligibility(ctx, tx, a, o)
	if err != nil {
		return err
	}
	var matches bool
	err = tx.QueryRowContext(ctx, `
		SELECT d.policy_id=$3 AND d.permission_id=$4
		  AND (SELECT array_agg(e.evidence_id::text ORDER BY e.evidence_id::text) FROM eligibility_evidence e
		       WHERE (e.facility_id,e.decision_id)=(d.facility_id,d.id))
		      = (SELECT array_agg(id ORDER BY id) FROM unnest($5::text[]) AS proof(id))
		FROM eligibility_decision d WHERE (d.facility_id,d.id)=($1,$2)
	`, a.FacilityID, m.submissionID, policy, candidate.permissionID, candidate.evidenceIDs).Scan(&matches)
	if err != nil {
		return err
	}
	if !matches {
		return core.Problem(http.StatusConflict, "move_evidence_changed")
	}
	return nil
}

func readInstruction(ctx context.Context, tx *sql.Tx, a core.Actor, m MoveRecord, o OfferRecord) (*oneTimeMoveInstruction, error) {
	var result oneTimeMoveInstruction
	err := tx.QueryRowContext(ctx, `
		WITH ends AS (
			SELECT side.name,e.*,s.session_ref,
			       least(n.usable_until,clock_timestamp()+interval '2 minutes',
			             e.observed_at+interval '5 minutes',e.observed_at+src.list_max_age) AS cutoff
			FROM (VALUES ('origin',$4::uuid),('destination',$5::uuid)) side(name,id)
			JOIN booking_endpoint e ON (e.facility_id,e.id)=($1,side.id)
			JOIN opening n ON (n.facility_id,n.id)=(e.facility_id,$2)
			JOIN source_observation obs ON (obs.facility_id,obs.id)=(e.facility_id,e.source_observation_id)
			JOIN source_epoch ep ON (ep.facility_id,ep.id)=(obs.facility_id,obs.epoch_id)
			JOIN source_system src ON (src.facility_id,src.id)=(ep.facility_id,ep.source_id)
			LEFT JOIN theatre_session s ON (s.facility_id,s.id)=(e.facility_id,e.session_id)
			WHERE ep.active AND src.list_max_age IS NOT NULL
		)
		SELECT min(e.cutoff),jsonb_build_object('caseRef',c.waiting_list_ref,'procedure',c.procedure_code,'side',c.side,
		    'slots',jsonb_object_agg(e.name,jsonb_strip_nulls(jsonb_build_object('disposition',e.disposition,
		        'sessionRef',e.session_ref,'start',lower(e.slot),'end',upper(e.slot),'waitingListRef',e.waiting_list_ref))))
		FROM ends e JOIN operative_case c ON (c.facility_id,c.id)=(e.facility_id,$3)
		GROUP BY c.waiting_list_ref,c.procedure_code,c.side
		HAVING count(*)=2 AND min(e.cutoff)>clock_timestamp()
	`, a.FacilityID, o.OpeningID, m.CaseID, m.expectedOrigin, m.expectedDest).Scan(&result.UsableUntil, &result.Endpoints)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, core.Problem(http.StatusConflict, "move_instruction_expired")
	}
	return &result, err
}

package offers

import (
	"context"
	"database/sql"
	"errors"
	"net/http"
	"strings"
	"time"

	"github.com/jackc/pgx/v5/pgconn"

	"github.com/nyashahama/casebaton/internal/staff/core"
)

type moveSourceCheck struct {
	Reference  string    `json:"reference"`
	ObservedAt time.Time `json:"observedAt"`
}

func (check *moveSourceCheck) valid() bool {
	check.Reference = strings.TrimSpace(check.Reference)
	check.ObservedAt = check.ObservedAt.UTC()
	return core.ValidReference(check.Reference) && !check.ObservedAt.IsZero() && check.ObservedAt.Year() > 0
}

type moveSubmission struct {
	Origin      moveSourceCheck `json:"origin"`
	Destination moveSourceCheck `json:"destination"`
}

func SubmitMove(r *http.Request, tx *sql.Tx, a core.Actor) (core.Reply, error) {
	var input moveSubmission
	if err := core.ReadCommandBody(r, &input); err != nil {
		return core.Reply{}, err
	}
	if !input.Origin.valid() || !input.Destination.valid() {
		return core.Reply{}, core.Problem(http.StatusUnprocessableEntity, "move_checks_required")
	}
	return RunMoveCommand(r, tx, a, SubmitMoveOperation, input, func(m MoveRecord, o OfferRecord) (core.CommandResult, error) {
		return recordMoveSubmission(r.Context(), tx, a, m, o, input)
	})
}

func requireStaffBooking(ctx context.Context, tx *sql.Tx, a core.Actor) error {
	var enabled bool
	err := tx.QueryRowContext(ctx, `
		SELECT booking_enabled AND booking_mode IN ('staff_mediated','adapter_mediated')
		FROM site_control WHERE facility_id=$1
	`, a.FacilityID).Scan(&enabled)
	if err == nil && !enabled {
		return core.Problem(http.StatusConflict, "booking_disabled")
	}
	return err
}

// Read the same eligibility rules used for offers, ignoring only this patient's own reserved slots.
func moveEligibility(ctx context.Context, tx *sql.Tx, a core.Actor, o OfferRecord) (string, offerCandidate, error) {
	var candidate offerCandidate
	changed := core.Problem(http.StatusConflict, "move_no_longer_eligible")
	policyID, policy, err := readCandidatePolicy(ctx, tx, a.FacilityID, o.OpeningID)
	if err != nil {
		var rejected core.RequestError
		if errors.As(err, &rejected) {
			return "", candidate, changed
		}
		return "", candidate, err
	}
	var version int64
	err = tx.QueryRowContext(ctx, "SELECT version FROM opening WHERE (facility_id,id)=($1,$2)", a.FacilityID, o.OpeningID).Scan(&version)
	if err != nil {
		return "", candidate, err
	}
	candidate, err = readOfferCandidate(ctx, tx, a, o.OpeningID, version, o.CaseID, policyID, policy, o.ID)
	if err != nil {
		var rejected core.RequestError
		if errors.As(err, &rejected) {
			return "", candidate, changed
		}
		return "", candidate, err
	}
	if len(candidate.blockers) != 0 || candidate.permissionID != o.permissionID || candidate.originID == nil ||
		*candidate.originID != o.originID || candidate.destinationID != o.destinationID {
		return "", candidate, changed
	}
	return policyID, candidate, nil
}

func recordMoveSubmission(ctx context.Context, tx *sql.Tx, a core.Actor, m MoveRecord, o OfferRecord, input moveSubmission) (core.CommandResult, error) {
	var result core.CommandResult
	if err := requireEffectsOpen(a); err != nil {
		return result, err
	}
	if m.State != "prepared" {
		return result, core.Problem(http.StatusConflict, "move_not_prepared")
	}
	if err := requireStaffBooking(ctx, tx, a); err != nil {
		return result, err
	}
	policyID, candidate, err := moveEligibility(ctx, tx, a, o)
	if err != nil {
		return result, err
	}

	// Each new observation names what the booker saw in the hospital system. The slot comes from the held offer.
	var originID, destID string
	err = tx.QueryRowContext(ctx, `SELECT origin_endpoint_id,destination_endpoint_id FROM offer WHERE (facility_id,id)=($1,$2)`,
		a.FacilityID, o.ID).Scan(&originID, &destID)
	if err != nil {
		return result, err
	}
	originID, err = pinUnchangedEndpoint(ctx, tx, a, originID, m.CreatedAt, input.Origin)
	if err != nil {
		return result, err
	}
	destID, err = pinUnchangedEndpoint(ctx, tx, a, destID, m.CreatedAt, input.Destination)
	if err != nil {
		return result, err
	}

	var decision string
	err = tx.QueryRowContext(ctx, `
		INSERT INTO eligibility_decision (facility_id,case_id,opening_id,policy_id,permission_id,gate,evaluated_by_staff_id,reason_code)
		VALUES ($1,$2,$3,$4,$5,'submit',$6,'current_evidence') RETURNING id
	`, a.FacilityID, m.CaseID, o.OpeningID, policyID, candidate.permissionID, a.StaffID).Scan(&decision)
	if err != nil {
		return result, err
	}
	if _, err := tx.ExecContext(ctx, `
		INSERT INTO eligibility_evidence (facility_id,decision_id,case_id,evidence_id)
		SELECT $1,$2,$3,id::uuid FROM unnest($4::text[]) id
	`, a.FacilityID, decision, m.CaseID, candidate.evidenceIDs); err != nil {
		return result, err
	}
	err = tx.QueryRowContext(ctx, `
		UPDATE booking_move SET state='submitted',version=version+1,executor_staff_id=$3,execution_mode='staff',
		    submission_eligibility_id=$4,expected_origin_endpoint_id=$5,expected_destination_endpoint_id=$6
		WHERE (facility_id,id)=($1,$2) RETURNING state,version,submitted_at
	`, a.FacilityID, m.ID, a.StaffID, decision, originID, destID).Scan(&m.State, &m.Version, &m.SubmittedAt)
	if err != nil {
		return result, moveStateError(err, "move_no_longer_eligible")
	}
	// This pins one intent. A separate command will decide whether it can issue the instruction.
	_, err = tx.ExecContext(ctx, `
		INSERT INTO move_attempt (facility_id,move_id,operation_key,executor_staff_id) VALUES ($1,$2,$3,$4)
	`, a.FacilityID, m.ID, m.OperationKey, a.StaffID)
	result = core.CommandResult{Target: m.ID, Body: moveCommandBody(m)}
	result.Body["submittedAt"] = m.SubmittedAt
	return result, err
}

func pinUnchangedEndpoint(ctx context.Context, tx *sql.Tx, a core.Actor, baseID string, earliest time.Time, proof moveSourceCheck) (string, error) {
	var id string
	err := tx.QueryRowContext(ctx, `
		WITH new_proof AS (
			INSERT INTO source_observation (facility_id,epoch_id,observation_kind,source_locator,observed_at,observed_by)
			SELECT b.facility_id,old.epoch_id,'move_check',$3,$4,$5
			FROM booking_endpoint b
			JOIN source_observation old ON (old.facility_id,old.id)=(b.facility_id,b.source_observation_id)
			JOIN source_epoch ep ON (ep.facility_id,ep.id)=(old.facility_id,old.epoch_id)
			JOIN source_system src ON (src.facility_id,src.id)=(ep.facility_id,ep.source_id)
			WHERE (b.facility_id,b.id)=($1,$2) AND ep.active
			  AND $4::timestamptz>=greatest($6,old.observed_at)
			  AND $4<=clock_timestamp() AND $4+src.list_max_age>clock_timestamp()
			RETURNING id, observed_at
		)
		INSERT INTO booking_endpoint (facility_id,source_observation_id,verifier_staff_id,observed_at,
		    disposition,session_id,room_id,slot,case_id,booking_id,booking_observation_id,waiting_list_ref)
		SELECT e.facility_id,p.id,$5,p.observed_at,e.disposition,e.session_id,e.room_id,e.slot,e.case_id,
		       e.booking_id,e.booking_observation_id,e.waiting_list_ref
		FROM booking_endpoint e CROSS JOIN new_proof p WHERE (e.facility_id,e.id)=($1,$2)
		RETURNING id
	`, a.FacilityID, baseID, proof.Reference, proof.ObservedAt, a.StaffID, earliest).Scan(&id)
	if errors.Is(err, sql.ErrNoRows) {
		return "", core.Problem(http.StatusUnprocessableEntity, "move_checks_stale")
	}
	return id, err
}

func moveStateError(err error, code string) error {
	var pg *pgconn.PgError
	if errors.As(err, &pg) && pg.Code == "23514" {
		return core.Problem(http.StatusConflict, code)
	}
	return err
}

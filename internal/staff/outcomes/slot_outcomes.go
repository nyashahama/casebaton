package outcomes

import (
	"database/sql"
	"errors"
	"net/http"

	"github.com/nyashahama/casebaton/internal/staff/core"
	"github.com/nyashahama/casebaton/internal/staff/offers"
	"github.com/nyashahama/casebaton/internal/staff/sources"
)

const SlotDispositionOperation = "record_slot_disposition"

type slotDispositionInput struct {
	EndpointKind        string `json:"endpointKind"`
	SourceObservationID string `json:"sourceObservationId"`
	PreviousRevisionID  string `json:"previousRevisionId,omitempty"`
	Disposition         string `json:"disposition"`
	SuccessorOpeningID  string `json:"successorOpeningId,omitempty"`
	RegisterRevisionID  string `json:"registerRevisionId,omitempty"`
}

func (in *slotDispositionInput) valid() bool {
	switch in.Disposition {
	case "unresolved", "staffed_opening", "completed", "idle", "closed", "censored":
	default:
		return false
	}
	return (in.EndpointKind == "origin" || in.EndpointKind == "destination") &&
		(in.Disposition == "staffed_opening") == (in.SuccessorOpeningID != "") &&
		(in.Disposition == "completed") == (in.RegisterRevisionID != "") &&
		core.NormalizeID(&in.SourceObservationID, true) && core.NormalizeID(&in.PreviousRevisionID, false) &&
		core.NormalizeID(&in.SuccessorOpeningID, false) && core.NormalizeID(&in.RegisterRevisionID, false)
}

func RecordSlotDisposition(r *http.Request, tx *sql.Tx, a core.Actor) (core.Reply, error) {
	if err := core.RequireFacilityCommand(r, tx, a, SlotDispositionOperation); err != nil {
		return core.Reply{}, err
	}
	var input slotDispositionInput
	if err := core.ReadCommandBody(r, &input); err != nil {
		return core.Reply{}, err
	}
	if !input.valid() {
		return core.Reply{}, core.Problem(http.StatusUnprocessableEntity, "invalid_slot_disposition")
	}
	return offers.RunMoveCommand(r, tx, a, SlotDispositionOperation, input, func(m offers.MoveRecord, o offers.OfferRecord) (core.CommandResult, error) {
		return appendSlotDisposition(r, tx, a, m, o, input)
	})
}

func appendSlotDisposition(r *http.Request, tx *sql.Tx, a core.Actor, m offers.MoveRecord, o offers.OfferRecord, in slotDispositionInput) (core.CommandResult, error) {
	var result core.CommandResult
	ctx := r.Context()
	if _, _, _, err := readOutcomeSource(r, tx, a, in.SourceObservationID, sources.SlotWitnessKind); err != nil {
		return result, err
	}
	var endpointID string
	err := tx.QueryRowContext(ctx, `
		SELECT CASE $3 WHEN 'origin' THEN origin_endpoint_id ELSE destination_endpoint_id END
		FROM offer WHERE (facility_id,id)=($1,$2)
	`, a.FacilityID, o.ID, in.EndpointKind).Scan(&endpointID)
	if err != nil {
		return result, err
	}
	if in.RegisterRevisionID != "" {
		var performedCase string
		err = tx.QueryRowContext(ctx, `
			SELECT r.case_id FROM operative_register_revision r
			WHERE (r.facility_id,r.id)=($1,$2) AND NOT EXISTS (
				SELECT FROM operative_register_revision newer
				WHERE (newer.facility_id,newer.previous_id)=(r.facility_id,r.id)
			)
		`, a.FacilityID, in.RegisterRevisionID).Scan(&performedCase)
		if errors.Is(err, sql.ErrNoRows) {
			return result, core.Problem(http.StatusUnprocessableEntity, "outcome_evidence_mismatch")
		}
		if err != nil {
			return result, err
		}
		if err := core.RequireCase(ctx, tx, a, "view_case", performedCase); err != nil {
			return result, err
		}
	}

	var previous string
	revision := 1
	err = tx.QueryRowContext(ctx, `
		SELECT id,revision+1 FROM slot_disposition
		WHERE (facility_id,move_id,endpoint_kind)=($1,$2,$3) ORDER BY revision DESC LIMIT 1
	`, a.FacilityID, m.ID, in.EndpointKind).Scan(&previous, &revision)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return result, err
	}
	if previous != in.PreviousRevisionID {
		return result, core.Problem(http.StatusPreconditionFailed, "slot_revision_changed")
	}
	var id string
	err = tx.QueryRowContext(ctx, `
		INSERT INTO slot_disposition (facility_id,move_id,endpoint_kind,endpoint_id,revision,previous_id,
			source_observation_id,disposition,successor_opening_id,register_revision_id,recorded_by_staff_id)
		VALUES ($1,$2,$3,$4,$5,nullif($6,'')::uuid,$7,$8,nullif($9,'')::uuid,nullif($10,'')::uuid,$11)
		RETURNING id
	`, a.FacilityID, m.ID, in.EndpointKind, endpointID, revision, previous, in.SourceObservationID, in.Disposition,
		in.SuccessorOpeningID, in.RegisterRevisionID, a.StaffID).Scan(&id)
	if err != nil {
		return result, outcomeConstraint(err)
	}
	return core.CommandResult{Target: id, Body: map[string]any{
		"moveId": m.ID, "caseId": m.CaseID, "moveVersion": m.Version, "endpointKind": in.EndpointKind,
		"slotRevisionId": id, "revision": revision, "disposition": in.Disposition,
	}}, nil
}

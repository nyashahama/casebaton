package sources

import (
	"database/sql"
	"errors"
	"net/http"
	"regexp"
	"strings"
	"time"

	"github.com/nyashahama/casebaton/internal/staff/core"
)

const RecordOutcomeObservationOperation = "record_outcome_observation"

const (
	RegisterWitnessKind = "outcome_register"
	FinanceWitnessKind  = "outcome_finance"
	SlotWitnessKind     = "outcome_slot"
)

var outcomeSourceReference = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9._:/+@=-]{0,199}$`)

type outcomeObservationInput struct {
	Kind       string    `json:"kind"`
	Reference  string    `json:"reference"`
	ObservedAt time.Time `json:"observedAt"`
}

func RecordOutcomeObservation(r *http.Request, tx *sql.Tx, a core.Actor) (core.Reply, error) {
	sourceID := strings.ToLower(r.PathValue("source"))
	if !core.UUIDPattern.MatchString(sourceID) {
		return core.Reply{}, core.Problem(http.StatusNotFound, "not_found")
	}
	if err := core.RequireSource(r.Context(), tx, a, RecordOutcomeObservationOperation, sourceID); err != nil {
		return core.Reply{}, err
	}
	var input outcomeObservationInput
	if err := core.ReadCommandBody(r, &input); err != nil {
		return core.Reply{}, err
	}
	var kind string
	switch input.Kind {
	case "register":
		kind = RegisterWitnessKind
	case "finance":
		kind = FinanceWitnessKind
	case "slot":
		kind = SlotWitnessKind
	default:
		return core.Reply{}, core.Problem(http.StatusUnprocessableEntity, "invalid_outcome_observation")
	}
	input.Reference = strings.TrimSpace(input.Reference)
	input.ObservedAt = input.ObservedAt.UTC().Truncate(time.Microsecond)
	if !outcomeSourceReference.MatchString(input.Reference) || input.ObservedAt.IsZero() || input.ObservedAt.Year() < 1 {
		return core.Reply{}, core.Problem(http.StatusUnprocessableEntity, "invalid_outcome_observation")
	}
	intent := struct {
		SourceID    string
		Observation outcomeObservationInput
	}{sourceID, input}
	return core.RunAuthorizedCommand(r, tx, a, RecordOutcomeObservationOperation, "source_observation", intent, http.StatusCreated, nil, func() (core.CommandResult, error) {
		return saveOutcomeObservation(r, tx, a, sourceID, kind, input)
	})
}

func saveOutcomeObservation(r *http.Request, tx *sql.Tx, a core.Actor, sourceID, kind string, input outcomeObservationInput) (core.CommandResult, error) {
	var result core.CommandResult
	ctx := r.Context()
	var epoch *string
	if err := tx.QueryRowContext(ctx, `SELECT lock_outcome_source_epoch($1)`, sourceID).Scan(&epoch); err != nil {
		return result, err
	}
	if epoch == nil {
		return result, core.Problem(http.StatusConflict, "source_epoch_unavailable")
	}
	var id string
	err := tx.QueryRowContext(ctx, `
		INSERT INTO source_observation (facility_id,epoch_id,observation_kind,source_locator,observed_at,observed_by)
		SELECT $1,$2,$3,$4,$5,$6 WHERE $5::timestamptz<=clock_timestamp()
		RETURNING id
	`, a.FacilityID, epoch, kind, input.Reference, input.ObservedAt, a.StaffID).Scan(&id)
	if errors.Is(err, sql.ErrNoRows) {
		return result, core.Problem(http.StatusUnprocessableEntity, "observation_in_future")
	}
	if err != nil {
		return result, err
	}
	return core.CommandResult{Target: sourceID, AuditRef: id, Body: map[string]any{
		"sourceObservationId": id, "sourceId": sourceID, "epochId": *epoch, "kind": input.Kind, "observedAt": input.ObservedAt,
	}}, nil
}

func ReadOutcomeObservationReceipt(r *http.Request, tx *sql.Tx, a core.Actor) (core.Reply, error) {
	return core.ReadAuthorizedReceipt(r, tx, a, RecordOutcomeObservationOperation, func(sourceID string) error {
		return core.RequireSource(r.Context(), tx, a, RecordOutcomeObservationOperation, sourceID)
	})
}

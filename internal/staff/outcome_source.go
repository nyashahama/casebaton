package staff

import (
	"database/sql"
	"encoding/json"
	"errors"
	"net/http"
	"regexp"
	"strings"
	"time"
)

const recordOutcomeObservationOperation = "record_outcome_observation"

const (
	registerWitnessKind = "outcome_register"
	financeWitnessKind  = "outcome_finance"
	slotWitnessKind     = "outcome_slot"
)

var outcomeSourceReference = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9._:/+@=-]{0,199}$`)

type outcomeObservationInput struct {
	Kind       string    `json:"kind"`
	Reference  string    `json:"reference"`
	ObservedAt time.Time `json:"observedAt"`
}

func recordOutcomeObservation(r *http.Request, tx *sql.Tx, a Actor) (Reply, error) {
	sourceID := strings.ToLower(r.PathValue("source"))
	if !fundingUUID.MatchString(sourceID) {
		return Reply{}, problem(http.StatusNotFound, "not_found")
	}
	if err := requireSource(r.Context(), tx, a, recordOutcomeObservationOperation, sourceID); err != nil {
		return Reply{}, err
	}
	var input outcomeObservationInput
	if err := readCommandBody(r, &input); err != nil {
		return Reply{}, err
	}
	var kind string
	switch input.Kind {
	case "register":
		kind = registerWitnessKind
	case "finance":
		kind = financeWitnessKind
	case "slot":
		kind = slotWitnessKind
	default:
		return Reply{}, problem(http.StatusUnprocessableEntity, "invalid_outcome_observation")
	}
	input.Reference = strings.TrimSpace(input.Reference)
	input.ObservedAt = input.ObservedAt.UTC().Truncate(time.Microsecond)
	if !outcomeSourceReference.MatchString(input.Reference) || input.ObservedAt.IsZero() || input.ObservedAt.Year() < 1 {
		return Reply{}, problem(http.StatusUnprocessableEntity, "invalid_outcome_observation")
	}
	intent := struct {
		SourceID    string
		Observation outcomeObservationInput
	}{sourceID, input}
	return runAuthorizedCommand(r, tx, a, recordOutcomeObservationOperation, "source_observation", intent, func() (siteCommandResult, error) {
		return saveOutcomeObservation(r, tx, a, sourceID, kind, input)
	})
}

func saveOutcomeObservation(r *http.Request, tx *sql.Tx, a Actor, sourceID, kind string, input outcomeObservationInput) (siteCommandResult, error) {
	var result siteCommandResult
	ctx := r.Context()
	var epoch *string
	if err := tx.QueryRowContext(ctx, `SELECT lock_outcome_source_epoch($1)`, sourceID).Scan(&epoch); err != nil {
		return result, err
	}
	if epoch == nil {
		return result, problem(http.StatusConflict, "source_epoch_unavailable")
	}
	var id string
	err := tx.QueryRowContext(ctx, `
		INSERT INTO source_observation (facility_id,epoch_id,observation_kind,source_locator,observed_at,observed_by)
		SELECT $1,$2,$3,$4,$5,$6 WHERE $5::timestamptz<=clock_timestamp()
		RETURNING id
	`, a.FacilityID, epoch, kind, input.Reference, input.ObservedAt, a.StaffID).Scan(&id)
	if errors.Is(err, sql.ErrNoRows) {
		return result, problem(http.StatusUnprocessableEntity, "observation_in_future")
	}
	if err != nil {
		return result, err
	}
	return siteCommandResult{target: id, body: map[string]any{
		"sourceObservationId": id, "sourceId": sourceID, "epochId": *epoch, "kind": input.Kind, "observedAt": input.ObservedAt,
	}}, nil
}

func readOutcomeObservationReceipt(r *http.Request, tx *sql.Tx, a Actor) (Reply, error) {
	key, err := staffIdempotencyKey(r)
	if err != nil {
		return Reply{}, err
	}
	reply, err := readAuthorizedReceipt(r, tx, a, recordOutcomeObservationOperation, key)
	if err != nil {
		return Reply{}, err
	}
	var saved struct {
		SourceID string `json:"sourceId"`
	}
	if err := json.Unmarshal(reply.Body.(json.RawMessage), &saved); err != nil {
		return Reply{}, err
	}
	if err := requireSource(r.Context(), tx, a, recordOutcomeObservationOperation, saved.SourceID); err != nil {
		return Reply{}, err
	}
	return reply, nil
}

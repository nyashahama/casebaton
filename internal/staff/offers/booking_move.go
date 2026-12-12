package offers

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/nyashahama/casebaton/internal/staff/core"
)

const SubmitMoveOperation = "submit_booking_move"
const ReconcileMoveOperation = "reconcile_booking_move"

type MoveRecord struct {
	ID                              string          `json:"moveId"`
	CaseID                          string          `json:"caseId"`
	OfferID                         string          `json:"offerId"`
	State                           string          `json:"state"`
	Version                         int64           `json:"version"`
	CreatedAt                       time.Time       `json:"createdAt"`
	SubmittedAt                     *time.Time      `json:"submittedAt,omitempty"`
	OperationKey                    string          `json:"operationKey"`
	ReconciliationID                *string         `json:"reconciliationId,omitempty"`
	FollowUpTaskID                  *string         `json:"followUpTaskId,omitempty"`
	NextReviewAt                    *time.Time      `json:"nextReviewAt,omitempty"`
	BookingObservations             json.RawMessage `json:"bookingObservations,omitempty"`
	InstructionVerificationRequired bool            `json:"instructionVerificationRequired"`
	Reconciliation                  json.RawMessage `json:"reconciliation,omitempty"`
	// Origin and Destination describe the observations from before the move.
	Origin      json.RawMessage `json:"origin,omitempty"`
	Destination json.RawMessage `json:"destination,omitempty"`

	executorID     *string
	submissionID   *string
	expectedOrigin *string
	expectedDest   *string
	ownerID        string
}

func ReadMove(ctx context.Context, tx *sql.Tx, a core.Actor, id string, lock bool) (MoveRecord, error) {
	var m MoveRecord
	if !core.UUIDPattern.MatchString(id) {
		return m, core.Problem(http.StatusNotFound, "not_found")
	}
	query := `
		SELECT m.id,m.case_id,m.offer_id,m.state,m.version,m.created_at,m.submitted_at,m.operation_key,
		       m.executor_staff_id,m.submission_eligibility_id,m.expected_origin_endpoint_id,m.expected_destination_endpoint_id,
		       m.reconciliation_owner_staff_id,m.follow_up_task_id,m.reconciliation_id,
		       (SELECT t.due_at FROM work_task t WHERE (t.facility_id,t.id)=(m.facility_id,m.follow_up_task_id)
		       AND t.state IN ('open','in_progress','awaiting_evidence'))
		FROM booking_move m WHERE (m.facility_id,m.id)=($1,$2)
	`
	if lock {
		query += " FOR UPDATE"
	}
	err := tx.QueryRowContext(ctx, query, a.FacilityID, id).Scan(
		&m.ID, &m.CaseID, &m.OfferID, &m.State, &m.Version, &m.CreatedAt, &m.SubmittedAt, &m.OperationKey,
		&m.executorID, &m.submissionID, &m.expectedOrigin, &m.expectedDest, &m.ownerID, &m.FollowUpTaskID, &m.ReconciliationID, &m.NextReviewAt)
	if errors.Is(err, sql.ErrNoRows) {
		return m, core.Problem(http.StatusNotFound, "not_found")
	}
	return m, err
}

func MoveDetail(r *http.Request, tx *sql.Tx, a core.Actor) (core.Reply, error) {
	ctx := r.Context()
	canBook, err := core.HasFacility(ctx, tx, a, SubmitMoveOperation)
	if err != nil {
		return core.Reply{}, err
	}
	if !canBook {
		if err := core.RequireFacilityCommand(r, tx, a, ReconcileMoveOperation); err != nil {
			return core.Reply{}, err
		}
	}
	m, err := ReadMove(ctx, tx, a, strings.ToLower(r.PathValue("move")), false)
	if err != nil {
		return core.Reply{}, err
	}
	if err := core.HoldCaseAccess(ctx, tx, a, "view_case", m.CaseID); err != nil {
		return core.Reply{}, err
	}
	if m.SubmittedAt != nil {
		if err := loadMoveBookingObservations(ctx, tx, a, &m); err != nil {
			return core.Reply{}, err
		}
	}
	if err := loadMoveEnds(ctx, tx, a, &m); err != nil {
		return core.Reply{}, err
	}
	if err := loadMoveReadback(ctx, tx, a, &m); err != nil {
		return core.Reply{}, err
	}
	if err := core.AuditAccess(r, tx, a, "booking_move", "allowed"); err != nil {
		return core.Reply{}, err
	}
	return core.Reply{Body: m, Header: http.Header{"ETag": {strconv.Quote(strconv.FormatInt(m.Version, 10))}}}, nil
}

const moveEndpointSummarySQL = `jsonb_strip_nulls(jsonb_build_object(
    'disposition',e.disposition,'observedAt',e.observed_at,'sessionRef',s.session_ref,
    'start',lower(e.slot),'end',upper(e.slot),'waitingListRef',e.waiting_list_ref))`

// loadMoveEnds summarises the endpoints the move was checked against, or the offer's before submission.
func loadMoveEnds(ctx context.Context, tx *sql.Tx, a core.Actor, m *MoveRecord) error {
	var data []byte
	err := tx.QueryRowContext(ctx, `
		SELECT jsonb_object_agg(side.name,`+moveEndpointSummarySQL+`)
		FROM booking_move m JOIN offer o ON (o.facility_id,o.id)=(m.facility_id,m.offer_id)
		CROSS JOIN LATERAL (VALUES ('origin',coalesce(m.expected_origin_endpoint_id,o.origin_endpoint_id)),
		                           ('destination',coalesce(m.expected_destination_endpoint_id,o.destination_endpoint_id))) side(name,id)
		JOIN booking_endpoint e ON (e.facility_id,e.id)=(m.facility_id,side.id)
		LEFT JOIN theatre_session s ON (s.facility_id,s.id)=(e.facility_id,e.session_id)
		WHERE (m.facility_id,m.id)=($1,$2)
	`, a.FacilityID, m.ID).Scan(&data)
	if err != nil || data == nil {
		return err
	}
	var ends struct {
		Origin      json.RawMessage `json:"origin"`
		Destination json.RawMessage `json:"destination"`
	}
	if err := json.Unmarshal(data, &ends); err != nil {
		return err
	}
	m.Origin, m.Destination = ends.Origin, ends.Destination
	return nil
}

// A verify-only reply may have a receipt without a handoff. Recovery can also
// discover a possible handoff without either row.
const moveVerificationRequiredSQL = `
	EXISTS (
		SELECT FROM command_receipt c
		WHERE (c.facility_id,c.principal_id,c.operation,c.target_ref)=
		      (m.facility_id,m.executor_staff_id,'` + IssueMoveOperation + `',m.id::text)
	) OR EXISTS (
		SELECT FROM move_attempt a
		JOIN move_handoff h ON (h.facility_id,h.attempt_id)=(a.facility_id,a.id)
		WHERE (a.facility_id,a.move_id)=(m.facility_id,m.id)
	) OR EXISTS (
		SELECT FROM recovery_review r
		WHERE r.facility_id=m.facility_id AND r.effect_kind='booking' AND r.possible_effect_key=m.operation_key::text
	)
`

func loadMoveReadback(ctx context.Context, tx *sql.Tx, a core.Actor, m *MoveRecord) error {
	var reconciliation []byte
	err := tx.QueryRowContext(ctx, `
		SELECT (`+moveVerificationRequiredSQL+`), (
			SELECT jsonb_build_object('verifiedAt',r.verified_at) || coalesce((
				SELECT jsonb_object_agg(side.name,jsonb_strip_nulls(jsonb_build_object(
				    'disposition',e.disposition,'observedAt',e.observed_at,'noDuplicateBooking',e.no_duplicate_booking)))
				FROM (VALUES ('origin',r.origin_endpoint_id),('destination',r.destination_endpoint_id)) side(name,id)
				JOIN booking_endpoint e ON (e.facility_id,e.id)=(r.facility_id,side.id)
			),'{}'::jsonb)
			FROM move_reconciliation r WHERE (r.facility_id,r.move_id,r.id)=(m.facility_id,m.id,$3)
		)
		FROM booking_move m WHERE (m.facility_id,m.id)=($1,$2)
	`, a.FacilityID, m.ID, m.ReconciliationID).
		Scan(&m.InstructionVerificationRequired, &reconciliation)
	m.Reconciliation = reconciliation
	return err
}

func RunMoveCommand(r *http.Request, tx *sql.Tx, a core.Actor, operation string, input any,
	write func(MoveRecord, OfferRecord) (core.CommandResult, error)) (core.Reply, error) {
	ctx := r.Context()
	if err := core.RequireFacilityCommand(r, tx, a, operation); err != nil {
		return core.Reply{}, err
	}
	m, err := ReadMove(ctx, tx, a, strings.ToLower(r.PathValue("move")), false)
	if err != nil {
		return core.Reply{}, err
	}
	if err := core.RequireCase(ctx, tx, a, "view_case", m.CaseID); err != nil {
		return core.Reply{}, err
	}
	expected, err := core.ExpectedVersion(r)
	if err != nil {
		return core.Reply{}, err
	}
	intent := struct {
		MoveID  string
		Version int64
		Input   any
	}{m.ID, expected, input}
	reply, err := core.RunCommand(r, tx, a, operation, "booking_move", intent, func() (core.CommandResult, error) {
		current, offer, err := lockMoveContext(ctx, tx, a, m)
		if err != nil {
			return core.CommandResult{}, err
		}
		if current.Version != expected {
			return core.CommandResult{}, core.Problem(http.StatusPreconditionFailed, "version_changed")
		}
		return write(current, offer)
	})
	if err != nil {
		return core.Reply{}, err
	}
	// The case can move to a different practice before a caller retries.
	if err := core.HoldCaseAccess(ctx, tx, a, "view_case", m.CaseID); err != nil {
		return core.Reply{}, err
	}
	return reply, nil
}

func lockMoveContext(ctx context.Context, tx *sql.Tx, a core.Actor, m MoveRecord) (MoveRecord, OfferRecord, error) {
	offer, err := readOffer(ctx, tx, a, m.OfferID)
	if err != nil {
		return m, offer, err
	}
	// Hold the theatre lists before the case and move. Opening withdrawal uses this order too.
	var found bool
	err = tx.QueryRowContext(ctx, "SELECT lock_offer_context($1,$2,$3)", offer.OpeningID, m.CaseID, offer.originID).Scan(&found)
	if err != nil {
		return m, offer, err
	}
	if !found {
		return m, offer, core.Problem(http.StatusNotFound, "not_found")
	}
	if err := lockOfferCase(ctx, tx, a, m.CaseID); err != nil {
		return m, offer, err
	}
	m, err = ReadMove(ctx, tx, a, m.ID, true)
	return m, offer, err
}

func moveCommandBody(m MoveRecord) map[string]any {
	return map[string]any{"moveId": m.ID, "caseId": m.CaseID, "state": m.State, "version": m.Version, "operationKey": m.OperationKey}
}

package staff

import (
	"context"
	"database/sql"
	"errors"
	"net/http"
	"strconv"
	"strings"
	"time"
)

const submitMoveOperation = "submit_booking_move"
const reconcileMoveOperation = "reconcile_booking_move"

type moveRecord struct {
	ID           string     `json:"moveId"`
	CaseID       string     `json:"caseId"`
	OfferID      string     `json:"offerId"`
	State        string     `json:"state"`
	Version      int64      `json:"version"`
	CreatedAt    time.Time  `json:"createdAt"`
	SubmittedAt  *time.Time `json:"submittedAt,omitempty"`
	OperationKey string     `json:"operationKey"`

	executorID     *string
	submissionID   *string
	expectedOrigin *string
	expectedDest   *string
	ownerID        string
}

func readMove(ctx context.Context, tx *sql.Tx, a Actor, id string, lock bool) (moveRecord, error) {
	var m moveRecord
	if !fundingUUID.MatchString(id) {
		return m, problem(http.StatusNotFound, "not_found")
	}
	query := `
		SELECT id,case_id,offer_id,state,version,created_at,submitted_at,operation_key,
		       executor_staff_id,submission_eligibility_id,expected_origin_endpoint_id,expected_destination_endpoint_id,
		       reconciliation_owner_staff_id
		FROM booking_move WHERE (facility_id,id)=($1,$2)
	`
	if lock {
		query += " FOR UPDATE"
	}
	err := tx.QueryRowContext(ctx, query, a.FacilityID, id).Scan(
		&m.ID, &m.CaseID, &m.OfferID, &m.State, &m.Version, &m.CreatedAt, &m.SubmittedAt, &m.OperationKey,
		&m.executorID, &m.submissionID, &m.expectedOrigin, &m.expectedDest, &m.ownerID)
	if errors.Is(err, sql.ErrNoRows) {
		return m, problem(http.StatusNotFound, "not_found")
	}
	return m, err
}

func moveDetail(r *http.Request, tx *sql.Tx, a Actor) (Reply, error) {
	ctx := r.Context()
	canBook, err := hasFacility(ctx, tx, a, submitMoveOperation)
	if err != nil {
		return Reply{}, err
	}
	if !canBook {
		if err := requireFacilityCommand(r, tx, a, reconcileMoveOperation); err != nil {
			return Reply{}, err
		}
	}
	m, err := readMove(ctx, tx, a, strings.ToLower(r.PathValue("move")), false)
	if err != nil {
		return Reply{}, err
	}
	if err := holdFundingCaseAccess(ctx, tx, a, "view_case", m.CaseID); err != nil {
		return Reply{}, err
	}
	if err := auditAccess(r, tx, a, "booking_move", "allowed"); err != nil {
		return Reply{}, err
	}
	return Reply{Body: m, Header: http.Header{"ETag": {strconv.Quote(strconv.FormatInt(m.Version, 10))}}}, nil
}

func runMoveCommand(r *http.Request, tx *sql.Tx, a Actor, operation string, input any,
	write func(moveRecord, offerRecord) (siteCommandResult, error)) (Reply, error) {
	ctx := r.Context()
	if err := requireFacilityCommand(r, tx, a, operation); err != nil {
		return Reply{}, err
	}
	m, err := readMove(ctx, tx, a, strings.ToLower(r.PathValue("move")), false)
	if err != nil {
		return Reply{}, err
	}
	if err := requireCase(ctx, tx, a, "view_case", m.CaseID); err != nil {
		return Reply{}, err
	}
	expected, err := fundingExpectedVersion(r)
	if err != nil {
		return Reply{}, err
	}
	intent := struct {
		MoveID  string
		Version int64
		Input   any
	}{m.ID, expected, input}
	reply, err := runSiteCommand(r, tx, a, operation, "booking_move", intent, func() (siteCommandResult, error) {
		current, offer, err := lockMoveContext(ctx, tx, a, m)
		if err != nil {
			return siteCommandResult{}, err
		}
		if current.Version != expected {
			return siteCommandResult{}, problem(http.StatusPreconditionFailed, "version_changed")
		}
		return write(current, offer)
	})
	if err != nil {
		return Reply{}, err
	}
	// The case can move to a different practice before a caller retries.
	if err := holdFundingCaseAccess(ctx, tx, a, "view_case", m.CaseID); err != nil {
		return Reply{}, err
	}
	return reply, nil
}

func lockMoveContext(ctx context.Context, tx *sql.Tx, a Actor, m moveRecord) (moveRecord, offerRecord, error) {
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
		return m, offer, problem(http.StatusNotFound, "not_found")
	}
	if err := lockOfferCase(ctx, tx, a, m.CaseID); err != nil {
		return m, offer, err
	}
	m, err = readMove(ctx, tx, a, m.ID, true)
	return m, offer, err
}

func moveCommandBody(m moveRecord) map[string]any {
	return map[string]any{"moveId": m.ID, "caseId": m.CaseID, "state": m.State, "version": m.Version, "operationKey": m.OperationKey}
}

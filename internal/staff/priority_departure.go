package staff

import (
	"context"
	"database/sql"
	"errors"
	"net/http"
	"strings"
	"time"

	"github.com/jackc/pgx/v5/pgconn"
)

// The candidate screen refuses an offer while a higher-priority patient is eligible.
// A clerk can ask to depart from that order with a reason. Someone else with review
// authority approves or declines it. An approval lets exactly one offer go ahead,
// at the opening version the request named. Design: design/access-safety.md.

const (
	reviewPriorityDeparture   = "review_priority_departure"
	requestDepartureOperation = "request_priority_departure"
	decideDepartureOperation  = "decide_priority_departure"
)

type priorityDeparture struct {
	ID             string     `json:"id"`
	Version        int        `json:"version"`
	OpeningID      string     `json:"openingId"`
	OpeningVersion int64      `json:"openingVersion"`
	OpeningStart   *time.Time `json:"openingStart"`
	CaseID         string     `json:"caseId"`
	CaseLabel      string     `json:"caseLabel"`
	Priority       string     `json:"priority"`
	Reason         string     `json:"reason"`
	RequestedBy    string     `json:"requestedBy"`
	RequestedByID  string     `json:"requestedById"`
	RequestedAt    time.Time  `json:"requestedAt"`
	Decision       *string    `json:"decision"`
	DecisionNote   *string    `json:"decisionNote"`
	DecidedBy      *string    `json:"decidedBy"`
	DecidedAt      *time.Time `json:"decidedAt"`
	OfferID        *string    `json:"offerId"`
}

func listPriorityDepartures(r *http.Request, tx *sql.Tx, a Actor) (Reply, error) {
	ctx := r.Context()
	canReview, err := allowed(ctx, tx, a, reviewPriorityDeparture, "facility", a.FacilityID)
	if err != nil {
		return Reply{}, err
	}
	canRequest, err := allowed(ctx, tx, a, createOfferOperation, "facility", a.FacilityID)
	if err != nil {
		return Reply{}, err
	}
	if !canReview && !canRequest {
		return Reply{}, problem(http.StatusForbidden, "not_permitted")
	}
	state := r.URL.Query().Get("state")
	if state != "" && state != "open" && state != "all" {
		return Reply{}, problem(http.StatusBadRequest, "invalid_state")
	}
	rows, err := tx.QueryContext(ctx, `
		SELECT d.id,d.version,d.opening_id,d.opening_version,lower(e.slot),d.case_id,c.waiting_list_ref,c.priority,d.reason,
		       `+displayName("rq")+`,d.requested_by,d.requested_at,d.decision,d.decision_note,
		       (SELECT `+displayName("dc")+` FROM staff dc WHERE (dc.facility_id,dc.id)=(d.facility_id,d.decided_by)),
		       d.decided_at,d.offer_id
		FROM priority_departure d
		JOIN operative_case c ON (c.facility_id,c.id)=(d.facility_id,d.case_id)
		JOIN opening o ON (o.facility_id,o.id)=(d.facility_id,d.opening_id)
		JOIN booking_endpoint e ON (e.facility_id,e.id)=(o.facility_id,o.destination_endpoint_id)
		JOIN staff rq ON (rq.facility_id,rq.id)=(d.facility_id,d.requested_by)
		WHERE d.facility_id=$1 AND ($2<>'open' OR d.decision IS NULL)
		  AND staff_allowed($3,'view_case','case',d.case_id)
		ORDER BY d.decision IS NOT NULL, d.requested_at DESC LIMIT 200
	`, a.FacilityID, state, a.StaffID)
	if err != nil {
		return Reply{}, err
	}
	defer rows.Close()
	items := []priorityDeparture{}
	for rows.Next() {
		var d priorityDeparture
		if err := rows.Scan(&d.ID, &d.Version, &d.OpeningID, &d.OpeningVersion, &d.OpeningStart, &d.CaseID, &d.CaseLabel,
			&d.Priority, &d.Reason, &d.RequestedBy, &d.RequestedByID, &d.RequestedAt, &d.Decision, &d.DecisionNote,
			&d.DecidedBy, &d.DecidedAt, &d.OfferID); err != nil {
			return Reply{}, err
		}
		items = append(items, d)
	}
	if err := rows.Err(); err != nil {
		return Reply{}, err
	}
	return Reply{Body: map[string]any{"items": items, "canReview": canReview, "canRequest": canRequest}}, nil
}

type departureRequest struct {
	CaseID string `json:"caseId"`
	Reason string `json:"reason"`
}

// requestPriorityDeparture asks to offer this opening to a case out of priority order.
// If-Match carries the opening version the clerk screened.
func requestPriorityDeparture(r *http.Request, tx *sql.Tx, a Actor) (Reply, error) {
	// Anyone who may make offers may ask. Check that before reading the case.
	if err := requireFacilityCommand(r, tx, a, createOfferOperation); err != nil {
		return Reply{}, err
	}
	openingID := strings.ToLower(r.PathValue("opening"))
	if !fundingUUID.MatchString(openingID) {
		return Reply{}, problem(http.StatusNotFound, "not_found")
	}
	version, err := fundingExpectedVersion(r)
	if err != nil {
		return Reply{}, err
	}
	var input departureRequest
	if err := readCommandBody(r, &input); err != nil {
		return Reply{}, err
	}
	input.CaseID = strings.ToLower(input.CaseID)
	input.Reason = strings.TrimSpace(input.Reason)
	if !fundingUUID.MatchString(input.CaseID) || len(input.Reason) < 10 || len(input.Reason) > 500 {
		return Reply{}, problem(http.StatusUnprocessableEntity, "reason_required")
	}
	if err := requireCase(r.Context(), tx, a, "view_case", input.CaseID); err != nil {
		return Reply{}, err
	}
	intent := struct {
		OpeningID string
		Version   int64
		Input     departureRequest
	}{openingID, version, input}
	return runSiteCommandWithGrant(r, tx, a, requestDepartureOperation, createOfferOperation, "priority_departure", intent, func() (siteCommandResult, error) {
		var id string
		err := tx.QueryRowContext(r.Context(), `
			INSERT INTO priority_departure (facility_id,opening_id,opening_version,case_id,reason,requested_by)
			SELECT o.facility_id,o.id,o.version,$3,$4,$5 FROM opening o
			WHERE (o.facility_id,o.id)=($1,$2) AND o.version=$6 AND o.state='staffed'
			RETURNING id
		`, a.FacilityID, openingID, input.CaseID, input.Reason, a.StaffID, version).Scan(&id)
		if errors.Is(err, sql.ErrNoRows) {
			return siteCommandResult{}, problem(http.StatusPreconditionFailed, "version_changed")
		}
		var pg *pgconn.PgError
		if errors.As(err, &pg) && pg.Code == "23505" {
			return siteCommandResult{}, problem(http.StatusConflict, "departure_pending")
		}
		if err != nil {
			return siteCommandResult{}, err
		}
		return siteCommandResult{target: id, body: map[string]any{"departureId": id, "caseId": input.CaseID, "state": "requested"}}, nil
	})
}

type departureDecision struct {
	Decision string `json:"decision"`
	Note     string `json:"note"`
}

func decidePriorityDeparture(r *http.Request, tx *sql.Tx, a Actor) (Reply, error) {
	id := strings.ToLower(r.PathValue("departure"))
	if !fundingUUID.MatchString(id) {
		return Reply{}, problem(http.StatusNotFound, "not_found")
	}
	version, err := fundingExpectedVersion(r)
	if err != nil {
		return Reply{}, err
	}
	var input departureDecision
	if err := readCommandBody(r, &input); err != nil {
		return Reply{}, err
	}
	input.Note = strings.TrimSpace(input.Note)
	if (input.Decision != "approved" && input.Decision != "declined") || len(input.Note) > 500 ||
		(input.Decision == "declined" && input.Note == "") {
		return Reply{}, problem(http.StatusUnprocessableEntity, "invalid_decision")
	}
	intent := struct {
		ID       string
		Version  int64
		Decision departureDecision
	}{id, version, input}
	return runSiteCommandWithGrant(r, tx, a, decideDepartureOperation, reviewPriorityDeparture, "priority_departure", intent, func() (siteCommandResult, error) {
		ctx := r.Context()
		var caseID, requester string
		var current int64
		err := tx.QueryRowContext(ctx, "SELECT case_id,requested_by,version FROM priority_departure WHERE (facility_id,id)=($1,$2) FOR UPDATE",
			a.FacilityID, id).Scan(&caseID, &requester, &current)
		if errors.Is(err, sql.ErrNoRows) {
			return siteCommandResult{}, problem(http.StatusNotFound, "not_found")
		}
		if err != nil {
			return siteCommandResult{}, err
		}
		if err := requireCase(ctx, tx, a, "view_case", caseID); err != nil {
			return siteCommandResult{}, err
		}
		if current != version {
			return siteCommandResult{}, problem(http.StatusPreconditionFailed, "version_changed")
		}
		if requester == a.StaffID {
			return siteCommandResult{}, problem(http.StatusForbidden, "separate_reviewer_required")
		}
		if _, err := tx.ExecContext(ctx, `
			UPDATE priority_departure SET version=2,decision=$3,decision_note=nullif($4,''),decided_by=$5,decided_at=clock_timestamp()
			WHERE (facility_id,id)=($1,$2)
		`, a.FacilityID, id, input.Decision, input.Note, a.StaffID); err != nil {
			return siteCommandResult{}, err
		}
		return siteCommandResult{target: id, body: map[string]any{"departureId": id, "decision": input.Decision, "version": 2}}, nil
	})
}

// claimApprovedDeparture finds an unused approval for this opening version and case.
// The caller links it to the new offer in the same transaction.
func claimApprovedDeparture(ctx context.Context, tx *sql.Tx, a Actor, openingID string, version int64, caseID string) (string, error) {
	var id string
	err := tx.QueryRowContext(ctx, `
		SELECT id FROM priority_departure
		WHERE (facility_id,opening_id,case_id,opening_version)=($1,$2,$3,$4) AND decision='approved' AND offer_id IS NULL
		FOR UPDATE
	`, a.FacilityID, openingID, caseID, version).Scan(&id)
	if errors.Is(err, sql.ErrNoRows) {
		return "", nil
	}
	return id, err
}

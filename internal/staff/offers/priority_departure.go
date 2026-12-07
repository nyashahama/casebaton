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

// The candidate screen refuses an offer while a higher-priority patient is eligible.
// A clerk can ask to depart from that order with a reason. Someone else with review
// authority approves or declines it. An approval lets exactly one offer go ahead,
// at the opening version the request named. Design: docs/design/10-security.md.

const (
	ReviewPriorityDeparture   = "review_priority_departure"
	RequestDepartureOperation = "request_priority_departure"
	DecideDepartureOperation  = "decide_priority_departure"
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

func ListPriorityDepartures(r *http.Request, tx *sql.Tx, a core.Actor) (core.Reply, error) {
	ctx := r.Context()
	canReview, err := core.Allowed(ctx, tx, a, ReviewPriorityDeparture, "facility", a.FacilityID)
	if err != nil {
		return core.Reply{}, err
	}
	canRequest, err := core.Allowed(ctx, tx, a, CreateOfferOperation, "facility", a.FacilityID)
	if err != nil {
		return core.Reply{}, err
	}
	if !canReview && !canRequest {
		return core.Reply{}, core.Problem(http.StatusForbidden, "not_permitted")
	}
	state := r.URL.Query().Get("state")
	if state != "" && state != "open" && state != "all" {
		return core.Reply{}, core.Problem(http.StatusBadRequest, "invalid_state")
	}
	rows, err := tx.QueryContext(ctx, `
		SELECT d.id,d.version,d.opening_id,d.opening_version,lower(e.slot),d.case_id,c.waiting_list_ref,c.priority,d.reason,
		       `+core.DisplayNameSQL("rq")+`,d.requested_by,d.requested_at,d.decision,d.decision_note,
		       (SELECT `+core.DisplayNameSQL("dc")+` FROM staff dc WHERE (dc.facility_id,dc.id)=(d.facility_id,d.decided_by)),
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
		return core.Reply{}, err
	}
	defer rows.Close()
	items := []priorityDeparture{}
	for rows.Next() {
		var d priorityDeparture
		if err := rows.Scan(&d.ID, &d.Version, &d.OpeningID, &d.OpeningVersion, &d.OpeningStart, &d.CaseID, &d.CaseLabel,
			&d.Priority, &d.Reason, &d.RequestedBy, &d.RequestedByID, &d.RequestedAt, &d.Decision, &d.DecisionNote,
			&d.DecidedBy, &d.DecidedAt, &d.OfferID); err != nil {
			return core.Reply{}, err
		}
		items = append(items, d)
	}
	if err := rows.Err(); err != nil {
		return core.Reply{}, err
	}
	return core.Reply{Body: map[string]any{"items": items, "canReview": canReview, "canRequest": canRequest}}, nil
}

type departureRequest struct {
	CaseID string `json:"caseId"`
	Reason string `json:"reason"`
}

// RequestPriorityDeparture asks to offer this opening to a case out of priority order.
// If-Match carries the opening version the clerk screened.
func RequestPriorityDeparture(r *http.Request, tx *sql.Tx, a core.Actor) (core.Reply, error) {
	// Anyone who may make offers may ask. Check that before reading the case.
	if err := core.RequireFacilityCommand(r, tx, a, CreateOfferOperation); err != nil {
		return core.Reply{}, err
	}
	openingID := strings.ToLower(r.PathValue("opening"))
	if !core.UUIDPattern.MatchString(openingID) {
		return core.Reply{}, core.Problem(http.StatusNotFound, "not_found")
	}
	version, err := core.ExpectedVersion(r)
	if err != nil {
		return core.Reply{}, err
	}
	var input departureRequest
	if err := core.ReadCommandBody(r, &input); err != nil {
		return core.Reply{}, err
	}
	input.CaseID = strings.ToLower(input.CaseID)
	input.Reason = strings.TrimSpace(input.Reason)
	if !core.UUIDPattern.MatchString(input.CaseID) || len(input.Reason) < 10 || len(input.Reason) > 500 {
		return core.Reply{}, core.Problem(http.StatusUnprocessableEntity, "reason_required")
	}
	if err := core.RequireCase(r.Context(), tx, a, "view_case", input.CaseID); err != nil {
		return core.Reply{}, err
	}
	intent := struct {
		OpeningID string
		Version   int64
		Input     departureRequest
	}{openingID, version, input}
	return core.RunCommandWithGrant(r, tx, a, RequestDepartureOperation, CreateOfferOperation, "priority_departure", intent, func() (core.CommandResult, error) {
		var id string
		err := tx.QueryRowContext(r.Context(), `
			INSERT INTO priority_departure (facility_id,opening_id,opening_version,case_id,reason,requested_by)
			SELECT o.facility_id,o.id,o.version,$3,$4,$5 FROM opening o
			WHERE (o.facility_id,o.id)=($1,$2) AND o.version=$6 AND o.state='staffed'
			RETURNING id
		`, a.FacilityID, openingID, input.CaseID, input.Reason, a.StaffID, version).Scan(&id)
		if errors.Is(err, sql.ErrNoRows) {
			return core.CommandResult{}, core.Problem(http.StatusPreconditionFailed, "version_changed")
		}
		var pg *pgconn.PgError
		if errors.As(err, &pg) && pg.Code == "23505" {
			return core.CommandResult{}, core.Problem(http.StatusConflict, "departure_pending")
		}
		if err != nil {
			return core.CommandResult{}, err
		}
		return core.CommandResult{Target: id, Body: map[string]any{"departureId": id, "caseId": input.CaseID, "state": "requested"}}, nil
	})
}

type departureDecision struct {
	Decision string `json:"decision"`
	Note     string `json:"note"`
}

func DecidePriorityDeparture(r *http.Request, tx *sql.Tx, a core.Actor) (core.Reply, error) {
	id := strings.ToLower(r.PathValue("departure"))
	if !core.UUIDPattern.MatchString(id) {
		return core.Reply{}, core.Problem(http.StatusNotFound, "not_found")
	}
	version, err := core.ExpectedVersion(r)
	if err != nil {
		return core.Reply{}, err
	}
	var input departureDecision
	if err := core.ReadCommandBody(r, &input); err != nil {
		return core.Reply{}, err
	}
	input.Note = strings.TrimSpace(input.Note)
	if (input.Decision != "approved" && input.Decision != "declined") || len(input.Note) > 500 ||
		(input.Decision == "declined" && input.Note == "") {
		return core.Reply{}, core.Problem(http.StatusUnprocessableEntity, "invalid_decision")
	}
	intent := struct {
		ID       string
		Version  int64
		Decision departureDecision
	}{id, version, input}
	return core.RunCommandWithGrant(r, tx, a, DecideDepartureOperation, ReviewPriorityDeparture, "priority_departure", intent, func() (core.CommandResult, error) {
		ctx := r.Context()
		var caseID, requester string
		var current int64
		err := tx.QueryRowContext(ctx, "SELECT case_id,requested_by,version FROM priority_departure WHERE (facility_id,id)=($1,$2) FOR UPDATE",
			a.FacilityID, id).Scan(&caseID, &requester, &current)
		if errors.Is(err, sql.ErrNoRows) {
			return core.CommandResult{}, core.Problem(http.StatusNotFound, "not_found")
		}
		if err != nil {
			return core.CommandResult{}, err
		}
		if err := core.RequireCase(ctx, tx, a, "view_case", caseID); err != nil {
			return core.CommandResult{}, err
		}
		if current != version {
			return core.CommandResult{}, core.Problem(http.StatusPreconditionFailed, "version_changed")
		}
		if requester == a.StaffID {
			return core.CommandResult{}, core.Problem(http.StatusForbidden, "separate_reviewer_required")
		}
		if _, err := tx.ExecContext(ctx, `
			UPDATE priority_departure SET version=2,decision=$3,decision_note=nullif($4,''),decided_by=$5,decided_at=clock_timestamp()
			WHERE (facility_id,id)=($1,$2)
		`, a.FacilityID, id, input.Decision, input.Note, a.StaffID); err != nil {
			return core.CommandResult{}, err
		}
		return core.CommandResult{Target: id, Body: map[string]any{"departureId": id, "decision": input.Decision, "version": 2}}, nil
	})
}

// claimApprovedDeparture finds an unused approval for this opening version and case.
// The caller links it to the new offer in the same transaction.
func claimApprovedDeparture(ctx context.Context, tx *sql.Tx, a core.Actor, openingID string, version int64, caseID string) (string, error) {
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

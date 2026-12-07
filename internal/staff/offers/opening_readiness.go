package offers

import (
	"context"
	"database/sql"
	"errors"
	"net/http"
	"slices"
	"strings"
	"time"

	"github.com/nyashahama/casebaton/internal/staff/core"
)

// RequestReadinessOperation names the command that asks for a candidate's missing opening evidence.
const RequestReadinessOperation = "request_opening_readiness"

// The evidence an opening can need, in the order a candidate screen lists it.
var readinessKinds = []string{"funding", "clinical", "anaesthesia", "resources"}

type readinessRequest struct {
	CaseID string   `json:"caseId"`
	Kinds  []string `json:"kinds"`
}

// OpeningRequest is an open evidence task for one candidate and opening.
type OpeningRequest struct {
	Kind      string    `json:"kind"`
	TaskID    string    `json:"taskId"`
	State     string    `json:"state"`
	OwnerName string    `json:"ownerName"`
	DueAt     time.Time `json:"dueAt"`
}

// RequestOpeningReadiness gives each missing kind of opening evidence an owner and a due time.
// Funding goes to the case's funding liaison, clinical work to its clinical owner, and anaesthesia
// and resources to the facility's anaesthetist and pharmacy roles. Each owner then sees the request
// in their own inbox and records the evidence through POST /cases/{case}/evidence.
func RequestOpeningReadiness(r *http.Request, tx *sql.Tx, a core.Actor) (core.Reply, error) {
	if err := core.RequireFacilityCommand(r, tx, a, CreateOfferOperation); err != nil {
		return core.Reply{}, err
	}
	openingID := strings.ToLower(r.PathValue("opening"))
	if !core.UUIDPattern.MatchString(openingID) {
		return core.Reply{}, core.Problem(http.StatusNotFound, "not_found")
	}
	var input readinessRequest
	if err := core.ReadCommandBody(r, &input); err != nil {
		return core.Reply{}, err
	}
	input.CaseID = strings.ToLower(input.CaseID)
	if !core.UUIDPattern.MatchString(input.CaseID) || len(input.Kinds) == 0 || len(input.Kinds) > len(readinessKinds) {
		return core.Reply{}, core.Problem(http.StatusUnprocessableEntity, "invalid_readiness_request")
	}
	for _, kind := range input.Kinds {
		if !slices.Contains(readinessKinds, kind) {
			return core.Reply{}, core.Problem(http.StatusUnprocessableEntity, "invalid_readiness_request")
		}
	}
	slices.Sort(input.Kinds)
	input.Kinds = slices.Compact(input.Kinds)
	if err := core.RequireCase(r.Context(), tx, a, "view_case", input.CaseID); err != nil {
		return core.Reply{}, err
	}
	intent := struct {
		OpeningID string
		Input     readinessRequest
	}{openingID, input}
	return core.RunCommandWithGrant(r, tx, a, RequestReadinessOperation, CreateOfferOperation, "work_task", intent, func() (core.CommandResult, error) {
		ctx := r.Context()
		var open bool
		err := tx.QueryRowContext(ctx, `
			SELECT state='staffed' AND usable_until>clock_timestamp() FROM opening WHERE (facility_id,id)=($1,$2) FOR SHARE
		`, a.FacilityID, openingID).Scan(&open)
		if errors.Is(err, sql.ErrNoRows) {
			return core.CommandResult{}, core.Problem(http.StatusNotFound, "not_found")
		}
		if err != nil {
			return core.CommandResult{}, err
		}
		if !open {
			return core.CommandResult{}, core.Problem(http.StatusConflict, "opening_unavailable")
		}
		for _, kind := range input.Kinds {
			// A repeat request leaves open work alone and reopens work closed against stale evidence.
			if _, err := tx.ExecContext(ctx, `
				INSERT INTO work_task AS t (facility_id,case_id,requirement_kind,context_kind,opening_id,
				       owner_staff_id,owner_role,escalation_owner_id,due_at,changed_by,reason)
				SELECT c.facility_id,c.id,$4,'opening',o.id,owner.staff_id,
				       CASE WHEN owner.staff_id IS NULL THEN owner.role END,
				       CASE WHEN $4 IN ('anaesthesia','resources') THEN c.clinical_owner_id END,o.usable_until,$5,'opening evidence requested'
				FROM operative_case c JOIN opening o ON (o.facility_id,o.id)=(c.facility_id,$3)
				CROSS JOIN LATERAL (
				    SELECT CASE $4
				        WHEN 'funding' THEN (SELECT a.staff_id FROM case_assignment a
				            WHERE (a.facility_id,a.case_id,a.duty)=(c.facility_id,c.id,'funding') AND a.ended_at IS NULL
				            ORDER BY a.assigned_at DESC LIMIT 1)
				        WHEN 'clinical' THEN c.clinical_owner_id
				    END AS staff_id,
				    CASE $4 WHEN 'funding' THEN 'funding_liaison' WHEN 'clinical' THEN 'surgeon'
				        WHEN 'anaesthesia' THEN 'anaesthetist' ELSE 'pharmacy' END AS role
				) owner
				WHERE (c.facility_id,c.id)=($1,$2)
				ON CONFLICT (facility_id,case_id,requirement_kind,context_kind,context_id)
				DO UPDATE SET state='open',changed_by=excluded.changed_by,reason=excluded.reason
				WHERE t.state IN ('resolved','withdrawn')
			`, a.FacilityID, input.CaseID, openingID, kind, a.StaffID); err != nil {
				return core.CommandResult{}, err
			}
		}
		requests, err := ReadOpeningRequests(ctx, tx, a.FacilityID, openingID, input.CaseID)
		if err != nil {
			return core.CommandResult{}, err
		}
		return core.CommandResult{Target: input.CaseID + "/" + openingID, Body: map[string]any{
			"caseId": input.CaseID, "openingId": openingID, "requests": requests,
		}}, nil
	})
}

// ReadOpeningRequests returns the unresolved evidence tasks for one case and opening.
func ReadOpeningRequests(ctx context.Context, tx *sql.Tx, facilityID, openingID, caseID string) ([]OpeningRequest, error) {
	rows, err := tx.QueryContext(ctx, `
		SELECT t.requirement_kind,t.id,effective_task_state(t),
		       coalesce(`+core.DisplayNameSQL("s")+`,initcap(replace(t.owner_role,'_',' '))),t.due_at
		FROM work_task t LEFT JOIN staff s ON (s.facility_id,s.id)=(t.facility_id,t.owner_staff_id)
		WHERE (t.facility_id,t.opening_id,t.case_id,t.context_kind)=($1,$2,$3,'opening')
		  AND effective_task_state(t) IN ('open','in_progress','awaiting_evidence')
		ORDER BY t.requirement_kind
	`, facilityID, openingID, caseID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	requests := []OpeningRequest{}
	for rows.Next() {
		var item OpeningRequest
		if err := rows.Scan(&item.Kind, &item.TaskID, &item.State, &item.OwnerName, &item.DueAt); err != nil {
			return nil, err
		}
		requests = append(requests, item)
	}
	return requests, rows.Err()
}

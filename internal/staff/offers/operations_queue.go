package offers

import (
	"database/sql"
	"encoding/json"
	"net/http"
	"time"

	"github.com/nyashahama/casebaton/internal/staff/core"
)

func queueAllowed(r *http.Request, tx *sql.Tx, a core.Actor, primary, secondary string) (bool, error) {
	ok, err := core.HasFacility(r.Context(), tx, a, primary)
	if err != nil || ok {
		return ok, err
	}
	return core.HasFacility(r.Context(), tx, a, secondary)
}

func ListOperationalOpenings(r *http.Request, tx *sql.Tx, a core.Actor) (core.Reply, error) {
	ok, err := queueAllowed(r, tx, a, reviewCandidates, ApproveOpeningOperation)
	if err != nil {
		return core.Reply{}, err
	}
	for _, capability := range []string{"verify_funding", "verify_clinical", "verify_anaesthesia", "verify_resources"} {
		if ok {
			break
		}
		ok, err = core.Allowed(r.Context(), tx, a, capability, "any", nil)
		if err != nil {
			return core.Reply{}, err
		}
	}
	if !ok {
		return core.Reply{}, core.Problem(http.StatusForbidden, "not_permitted")
	}
	return readOperationalPage(r, tx, a, "opening", operationalOpeningsSQL)
}

func ListOperationalOffers(r *http.Request, tx *sql.Tx, a core.Actor) (core.Reply, error) {
	ok, err := queueAllowed(r, tx, a, RespondOfferOperation, CreateOfferOperation)
	if err != nil {
		return core.Reply{}, err
	}
	if !ok {
		return core.Reply{}, core.Problem(http.StatusForbidden, "not_permitted")
	}
	return readOperationalPage(r, tx, a, "offer", operationalOffersSQL, a.StaffID)
}

func ListOperationalMoves(r *http.Request, tx *sql.Tx, a core.Actor) (core.Reply, error) {
	canBook, err := queueAllowed(r, tx, a, SubmitMoveOperation, ReconcileMoveOperation)
	if err != nil {
		return core.Reply{}, err
	}
	canContact, err := queueAllowed(r, tx, a, AuthorisePatientContactOperation, RecordPatientContactOperation)
	if err != nil {
		return core.Reply{}, err
	}
	mode := r.URL.Query().Get("state")
	if mode != "" && mode != "closed" {
		return core.Reply{}, core.Problem(http.StatusBadRequest, "invalid_move_state")
	}
	history := mode == "closed"
	if (!canBook && !canContact) || (history && !canBook) {
		return core.Reply{}, core.Problem(http.StatusForbidden, "not_permitted")
	}
	return readOperationalPage(r, tx, a, "booking_move", operationalMovesSQL, a.StaffID, canBook, canContact, history)
}

func readOperationalPage(r *http.Request, tx *sql.Tx, a core.Actor, object, query string, scope ...any) (core.Reply, error) {
	limit, at, lastID, err := core.ReadPage(r)
	if err != nil {
		return core.Reply{}, err
	}
	params := append([]any{a.FacilityID, at, lastID, limit + 1}, scope...)
	rows, err := tx.QueryContext(r.Context(), query, params...)
	if err != nil {
		return core.Reply{}, err
	}
	defer rows.Close()
	items := []json.RawMessage{}
	var next *string
	var id string
	var sortAt time.Time
	for rows.Next() {
		if len(items) == limit {
			next = core.NextTaskCursor(sortAt, id)
			break
		}
		var item json.RawMessage
		if err := rows.Scan(&id, &sortAt, &item); err != nil {
			return core.Reply{}, err
		}
		items = append(items, item)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return core.Reply{}, err
	}
	if err := core.AuditAccess(r, tx, a, object, "allowed"); err != nil {
		return core.Reply{}, err
	}
	return core.Reply{Body: map[string]any{"items": items, "nextCursor": next}}, nil
}

const operationalOpeningsSQL = `
	SELECT o.id,o.usable_until,jsonb_build_object(
	    'openingId',o.id,'sessionId',e.session_id,'state',o.state,'version',o.version,
	    'startsAt',lower(e.slot),'usableUntil',o.usable_until)
	FROM opening o JOIN booking_endpoint e ON (e.facility_id,e.id)=(o.facility_id,o.destination_endpoint_id)
	WHERE o.facility_id=$1 AND o.state='staffed' AND o.usable_until>statement_timestamp()
	  AND ($2::timestamptz IS NULL OR (o.usable_until,o.id)>($2,$3::uuid))
	ORDER BY o.usable_until,o.id LIMIT $4
`

const operationalOffersSQL = `
	SELECT o.id,o.expires_at,jsonb_build_object(
	    'offerId',o.id,'caseId',o.case_id,'openingId',o.opening_id,
	    'state',o.state,'version',o.version,'expiresAt',o.expires_at)
	FROM offer o
	WHERE o.facility_id=$1 AND o.state='open' AND o.expires_at>statement_timestamp()
	  AND staff_allowed($5,'view_case','case',o.case_id)
	  AND ($2::timestamptz IS NULL OR (o.expires_at,o.id)>($2,$3::uuid))
	ORDER BY o.expires_at,o.id LIMIT $4
`

const operationalMovesSQL = `
	SELECT m.id,m.created_at,jsonb_build_object(
	    'moveId',m.id,'caseId',m.case_id,'openingId',o.opening_id,'state',m.state,'version',m.version,
	    'work',CASE WHEN $8 THEN 'history' WHEN m.state='confirmed' THEN 'patient_contact' ELSE 'booking' END)
	FROM booking_move m JOIN offer o ON (o.facility_id,o.id)=(m.facility_id,m.offer_id)
	WHERE m.facility_id=$1 AND staff_allowed($5,'view_case','case',m.case_id)
	  AND (
	      ($8 AND m.state IN ('confirmed','not_applied','superseded','withdrawn'))
	      OR (NOT $8 AND $6 AND m.state IN ('prepared','submitted','unknown','conflict'))
	      OR (NOT $8 AND $7 AND m.state='confirmed' AND (
	          NOT EXISTS (
	              SELECT FROM contact_attempt a JOIN contact_outcome r ON (r.facility_id,r.attempt_id)=(a.facility_id,a.id)
	              WHERE (a.facility_id,a.move_id)=(m.facility_id,m.id) AND a.purpose='official_confirmation'
	                AND r.outcome IN ('delivered','cancelled')
	          ) OR EXISTS (
	              SELECT FROM work_task t WHERE (t.facility_id,t.case_id,t.opening_id)=(m.facility_id,m.case_id,o.opening_id)
	                AND t.requirement_kind='` + patientContactTaskKind + `' AND t.state IN ('open','in_progress','awaiting_evidence')
	          )
	      ))
	  )
	  AND ($2::timestamptz IS NULL OR (m.created_at,m.id)>($2,$3::uuid))
	ORDER BY m.created_at,m.id LIMIT $4
`

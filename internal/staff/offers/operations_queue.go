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
	return readOperationalPage(r, tx, a, "opening", operationalOpeningsSQL(), a.StaffID)
}

func ListOperationalOffers(r *http.Request, tx *sql.Tx, a core.Actor) (core.Reply, error) {
	ok, err := queueAllowed(r, tx, a, RespondOfferOperation, CreateOfferOperation)
	if err != nil {
		return core.Reply{}, err
	}
	if !ok {
		return core.Reply{}, core.Problem(http.StatusForbidden, "not_permitted")
	}
	mode := r.URL.Query().Get("state")
	opening := r.URL.Query().Get("openingId")
	switch mode {
	case "", "handoff":
		if opening != "" {
			return core.Reply{}, core.Problem(http.StatusBadRequest, "invalid_offer_filter")
		}
	case "history":
		if !core.UUIDPattern.MatchString(opening) {
			return core.Reply{}, core.Problem(http.StatusBadRequest, "invalid_offer_filter")
		}
	default:
		return core.Reply{}, core.Problem(http.StatusBadRequest, "invalid_offer_filter")
	}
	return readOperationalPage(r, tx, a, "offer", operationalOffersSQL, a.StaffID, mode, opening)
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

// Page the openings before aggregating their outstanding requests. Verification
// access alone permits reading times, never other teams' patient work.
func operationalOpeningsSQL() string {
	return `
	WITH page AS (
		SELECT o.id,o.facility_id,o.state,o.version,o.usable_until,e.session_id,
		       lower(e.slot) AS starts_at,upper(e.slot) AS ends_at
		FROM opening o JOIN booking_endpoint e ON (e.facility_id,e.id)=(o.facility_id,o.destination_endpoint_id)
		WHERE o.facility_id=$1 AND o.state='staffed' AND o.usable_until>statement_timestamp()
		  AND ($2::timestamptz IS NULL OR (o.usable_until,o.id)>($2,$3::uuid))
		ORDER BY o.usable_until,o.id LIMIT $4
	)
	SELECT o.id,o.usable_until,jsonb_build_object(
	    'openingId',o.id,'sessionId',o.session_id,'state',o.state,'version',o.version,
	    'startsAt',o.starts_at,'usableUntil',o.usable_until)
	    || CASE WHEN staff_allowed($5,'` + reviewCandidates + `','facility',$1) THEN
	      jsonb_strip_nulls(jsonb_build_object('sessionRef',s.session_ref,'roomRef',room.source_ref,'endsAt',o.ends_at))
	      || jsonb_build_object('waitingChecks',COALESCE((
	        SELECT jsonb_agg(jsonb_build_object(
	            'caseId',t.case_id,'kind',t.requirement_kind,'dueAt',t.due_at,
	            'ownerName',coalesce(` + core.DisplayNameSQL("s") + `,initcap(replace(t.owner_role,'_',' '))),
	            'requestedAt',(SELECT max(r.recorded_at) FROM task_revision r
	                           WHERE (r.facility_id,r.task_id)=(t.facility_id,t.id) AND r.state='open')
	        ) ORDER BY t.due_at,t.case_id,t.requirement_kind)
	        FROM work_task t LEFT JOIN staff s ON (s.facility_id,s.id)=(t.facility_id,t.owner_staff_id)
	        WHERE (t.facility_id,t.opening_id,t.context_kind)=(o.facility_id,o.id,'opening')
	          AND t.requirement_kind IN ('funding','clinical','anaesthesia','resources')
	          AND effective_task_state(t) IN ('open','in_progress','awaiting_evidence')
	          AND staff_allowed($5,'view_case','case',t.case_id)
	          AND (SELECT decision FROM reserve_permission p WHERE (p.facility_id,p.case_id)=(t.facility_id,t.case_id)
	               ORDER BY p.version DESC LIMIT 1)='opted_in'
	      ),'[]'::jsonb)) ELSE '{}'::jsonb END
	FROM page o
	JOIN theatre_session s ON (s.facility_id,s.id)=(o.facility_id,o.session_id)
	LEFT JOIN facility_resource room ON (room.facility_id,room.id)=(s.facility_id,s.room_id)
	ORDER BY o.usable_until,o.id
`
}

const operationalOffersSQL = `
	SELECT o.id,o.expires_at,jsonb_strip_nulls(jsonb_build_object(
	    'offerId',o.id,'caseId',o.case_id,'openingId',o.opening_id,
	    'state',o.state,'version',o.version,'expiresAt',o.expires_at,'respondedAt',r.responded_at))
	FROM offer o
	LEFT JOIN offer_response r ON (r.facility_id,r.id)=(o.facility_id,o.response_id)
	WHERE o.facility_id=$1 AND (
	      ($6='' AND o.state='open' AND o.expires_at>statement_timestamp())
	      OR ($6='history' AND o.opening_id=nullif($7,'')::uuid AND o.state<>'open')
	      OR ($6='handoff' AND o.state='accepted' AND EXISTS (
	          SELECT FROM offer_person_claim c WHERE (c.facility_id,c.offer_id)=(o.facility_id,o.id) AND c.released_at IS NULL
	      ))
	  )
	  AND staff_allowed($5,'view_case','case',o.case_id)
	  AND ($2::timestamptz IS NULL OR (o.expires_at,o.id)>($2,$3::uuid))
	ORDER BY o.expires_at,o.id LIMIT $4
`

const operationalMovesSQL = `
	WITH page AS (
		SELECT m.id,m.facility_id,m.created_at,m.case_id,m.state,m.version,m.operation_key,
		       m.executor_staff_id,m.reconciliation_owner_staff_id,m.follow_up_task_id,o.opening_id,
		       coalesce(m.expected_origin_endpoint_id,o.origin_endpoint_id) AS origin_id,
		       coalesce(m.expected_destination_endpoint_id,o.destination_endpoint_id) AS destination_id,
		       CASE WHEN $8 THEN 'history' WHEN m.state='confirmed' THEN 'patient_contact' ELSE 'booking' END AS work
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
	)
	SELECT m.id,m.created_at,jsonb_strip_nulls(jsonb_build_object(
	    'moveId',m.id,'caseId',m.case_id,'openingId',m.opening_id,'state',m.state,'version',m.version,'work',m.work,
	    'ownerStaffId',CASE WHEN m.work='booking' THEN coalesce(task.owner_staff_id,m.reconciliation_owner_staff_id) END,
	    'nextReviewAt',CASE WHEN m.work='booking' THEN task.due_at ELSE callback.due_at END,
	    'instructionVerificationRequired',CASE WHEN m.work='booking' THEN (` + moveVerificationRequiredSQL + `) END
	)) || coalesce(ends.details,'{}'::jsonb)
	FROM page m
	LEFT JOIN work_task task ON m.work='booking' AND (task.facility_id,task.id)=(m.facility_id,m.follow_up_task_id)
		AND task.state IN ('open','in_progress','awaiting_evidence')
	LEFT JOIN LATERAL (
		SELECT jsonb_object_agg(side.name,` + moveEndpointSummarySQL + `) AS details
		FROM (VALUES ('origin',m.origin_id),('destination',m.destination_id)) side(name,id)
		JOIN booking_endpoint e ON (e.facility_id,e.id)=(m.facility_id,side.id)
		LEFT JOIN theatre_session s ON (s.facility_id,s.id)=(e.facility_id,e.session_id)
		WHERE m.work='booking'
	) ends ON true
	LEFT JOIN LATERAL (
		SELECT t.due_at
		FROM (
			SELECT c.owner_staff_id,c.authorised_at FROM contact_attempt c
			WHERE m.work='patient_contact' AND (c.facility_id,c.case_id,c.move_id)=(m.facility_id,m.case_id,m.id)
			  AND c.purpose='official_confirmation'
			ORDER BY c.authorised_at DESC,c.id DESC LIMIT 1
		) latest
		JOIN work_task t ON (t.facility_id,t.case_id,t.opening_id)=(m.facility_id,m.case_id,m.opening_id)
		WHERE t.context_kind='opening' AND t.requirement_kind='` + patientContactTaskKind + `'
		  AND t.state IN ('open','in_progress','awaiting_evidence') AND t.due_at>=latest.authorised_at
		  AND (latest.owner_staff_id=$5 OR staff_allowed($5,'` + supervisePatientContactOperation + `','facility',m.facility_id))
	) callback ON true
	ORDER BY m.created_at,m.id
`

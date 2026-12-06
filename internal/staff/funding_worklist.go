package staff

import (
	"database/sql"
	"encoding/base64"
	"encoding/json"
	"errors"
	"net/http"
	"regexp"
	"strconv"
	"time"
)

var fundingUUID = regexp.MustCompile(`^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$`)

type fundingWorklistItem struct {
	CaseID           string    `json:"caseId"`
	CaseLabel        string    `json:"caseLabel"`
	BookingID        string    `json:"bookingId"`
	CaseVersion      int64     `json:"caseVersion"`
	TaskID           string    `json:"taskId"`
	TaskState        string    `json:"taskState"`
	FundingStatus    string    `json:"fundingStatus"`
	Owner            string    `json:"owner"`
	HoldReason       *string   `json:"holdReason"`
	DueAt            time.Time `json:"dueAt"`
	PermittedActions []string  `json:"permittedActions"`
}

type fundingWorklist struct {
	SessionID         string                `json:"sessionId"`
	PublishedRevision *int64                `json:"publishedRevision"`
	SourceObservedAt  *time.Time            `json:"sourceObservedAt"`
	PublishedRowCount *int                  `json:"publishedRowCount"`
	SourceStatus      string                `json:"sourceStatus"`
	Items             []fundingWorklistItem `json:"items"`
	NextCursor        *string               `json:"nextCursor"`
}

type fundingCursor struct {
	DueAt  time.Time `json:"dueAt"`
	TaskID string    `json:"taskId"`
}

func worklist(r *http.Request, tx *sql.Tx, a Actor) (Reply, error) {
	q := r.URL.Query()
	session, state := q.Get("sessionId"), q.Get("taskState")
	if session == "" || len(session) > 200 {
		return Reply{}, problem(400, "invalid_session")
	}
	if state == "" {
		state = "unresolved"
	}
	if state != "unresolved" && state != "all" {
		return Reply{}, problem(400, "invalid_task_state")
	}
	limit := 50
	if raw := q.Get("limit"); raw != "" {
		n, err := strconv.Atoi(raw)
		if err != nil || n < 1 || n > 100 {
			return Reply{}, problem(400, "invalid_limit")
		}
		limit = n
	}
	var cursor fundingCursor
	var due, task any
	if raw := q.Get("cursor"); raw != "" {
		if len(raw) > 256 {
			return Reply{}, problem(400, "invalid_cursor")
		}
		decoded, err := base64.RawURLEncoding.DecodeString(raw)
		if err != nil || json.Unmarshal(decoded, &cursor) != nil || cursor.DueAt.IsZero() || !fundingUUID.MatchString(cursor.TaskID) {
			return Reply{}, problem(400, "invalid_cursor")
		}
		due, task = cursor.DueAt, cursor.TaskID
	}

	var result fundingWorklist
	var data []byte
	var matches int
	// Read publication and permitted rows in one statement so a publish cannot split the view.
	err := tx.QueryRowContext(r.Context(), fundingWorklistSQL, a.FacilityID, a.StaffID, session,
		q.Get("source"), state, due, task, limit+1).Scan(
		&result.SessionID, &result.PublishedRevision, &result.SourceObservedAt, &result.PublishedRowCount,
		&result.SourceStatus, &matches, &data,
	)
	if errors.Is(err, sql.ErrNoRows) {
		return Reply{}, problem(404, "session_not_found")
	}
	if err != nil {
		return Reply{}, err
	}
	if matches > 1 {
		return Reply{}, problem(409, "session_ambiguous")
	}
	if err := json.Unmarshal(data, &result.Items); err != nil {
		return Reply{}, err
	}
	if len(result.Items) > limit {
		result.Items = result.Items[:limit]
		last := result.Items[limit-1]
		payload, err := json.Marshal(fundingCursor{DueAt: last.DueAt, TaskID: last.TaskID})
		if err != nil {
			return Reply{}, err
		}
		next := base64.RawURLEncoding.EncodeToString(payload)
		result.NextCursor = &next
	}
	if err := auditAccess(r, tx, a, "worklist", "allowed"); err != nil {
		return Reply{}, err
	}
	return Reply{Status: http.StatusOK, Body: result}, nil
}

// Check each booking's scope before applying the cursor or page limit.
const fundingWorklistSQL = `
	WITH sessions AS MATERIALIZED (
		SELECT s.facility_id,s.id,s.session_ref,p.id AS publication_id,p.revision,p.expected_rows,p.extracted_at,
		       src.list_max_age,published_epoch.active,
		       staff_allowed($2,'view_worklist','facility',s.facility_id) AS whole_session
		FROM theatre_session s
		JOIN source_system src ON (src.facility_id,src.id)=(s.facility_id,s.source_id)
		LEFT JOIN roster_import p ON (p.facility_id,p.id)=(s.facility_id,s.published_import_id)
		LEFT JOIN source_epoch published_epoch ON (published_epoch.facility_id,published_epoch.id)=(p.facility_id,p.epoch_id)
		WHERE s.facility_id=$1 AND s.session_ref=$3 AND ($4='' OR src.namespace=$4)
	), permitted_bookings AS MATERIALIZED (
		SELECT b.facility_id,b.case_id,b.id AS booking_id,bo.session_id,bo.listed_procedure,bo.listed_side,
		       obs.observed_at,epoch.active,src.list_max_age
		FROM sessions s
		JOIN booking_observation bo ON (bo.facility_id,bo.session_id)=(s.facility_id,s.id)
		JOIN booking b ON (b.facility_id,b.current_observation_id)=(bo.facility_id,bo.id)
		JOIN source_observation obs ON (obs.facility_id,obs.id)=(bo.facility_id,bo.source_observation_id)
		JOIN source_epoch epoch ON (epoch.facility_id,epoch.id)=(obs.facility_id,obs.epoch_id)
		JOIN source_system src ON (src.facility_id,src.id)=(epoch.facility_id,epoch.source_id)
		WHERE s.whole_session OR staff_allowed($2,'view_worklist','case',b.case_id)
	), visible_sessions AS (
		SELECT s.*,count(*) OVER () AS matches
		FROM sessions s
		WHERE s.whole_session OR EXISTS (
			SELECT FROM permitted_bookings b WHERE (b.facility_id,b.session_id)=(s.facility_id,s.id)
		)
	), chosen AS (
		SELECT * FROM visible_sessions ORDER BY id LIMIT 1
	), page AS (
		SELECT v.case_id,c.waiting_list_ref,v.booking_id,v.case_version,v.task_id,v.task_state,v.funding_status,v.due_at,
		       coalesce(v.owner_role,owner.subject) AS owner,
		       coalesce(issue.reason,
		         CASE WHEN (c.procedure_code,c.side) IS DISTINCT FROM (b.listed_procedure,b.listed_side)
		              THEN 'procedure_or_side_changed'
		              WHEN b.active IS NOT TRUE OR b.list_max_age IS NULL
		                   OR b.observed_at > statement_timestamp()
		                   OR b.observed_at + b.list_max_age <= statement_timestamp()
		              THEN 'source_stale' END) AS hold_reason,
		       CASE WHEN staff_allowed($2,'view_case','case',v.case_id)
		            THEN ARRAY['view_case'] ELSE ARRAY[]::text[] END AS permitted_actions
		FROM chosen s
		JOIN permitted_bookings b ON (b.facility_id,b.session_id)=(s.facility_id,s.id)
		JOIN funding_worklist v ON (v.facility_id,v.booking_id)=(b.facility_id,b.booking_id)
		JOIN operative_case c ON (c.facility_id,c.id)=(v.facility_id,v.case_id)
		LEFT JOIN staff owner ON (owner.facility_id,owner.id)=(v.facility_id,v.owner_staff_id)
		LEFT JOIN LATERAL (
			SELECT i.reason FROM source_issue i
			WHERE (i.facility_id,i.session_id)=(s.facility_id,s.id) AND i.resolved_at IS NULL
			  AND (i.booking_id IS NULL OR i.booking_id=b.booking_id)
			ORDER BY i.opened_at DESC,i.id LIMIT 1
		) issue ON true
		WHERE (s.publication_id IS NOT NULL OR issue.reason IS NOT NULL)
		  AND ($5='all' OR v.task_state IN ('open','in_progress','awaiting_evidence'))
		  AND ($6::timestamptz IS NULL OR (v.due_at,v.task_id) > ($6,$7::uuid))
		ORDER BY v.due_at,v.task_id LIMIT $8
	)
	SELECT s.session_ref,s.revision,s.extracted_at,CASE WHEN s.whole_session THEN s.expected_rows END,
	       CASE
	         WHEN EXISTS (
	           SELECT FROM source_issue i WHERE (i.facility_id,i.session_id)=(s.facility_id,s.id)
	             AND i.resolved_at IS NULL AND (s.whole_session OR i.booking_id IS NULL
	             OR EXISTS (SELECT FROM permitted_bookings b WHERE (b.facility_id,b.booking_id)=(i.facility_id,i.booking_id)))
	         ) THEN 'needs_review'
	         WHEN s.publication_id IS NULL THEN 'unpublished'
	         WHEN s.active IS NOT TRUE OR s.list_max_age IS NULL OR s.extracted_at > statement_timestamp()
	              OR s.extracted_at + s.list_max_age <= statement_timestamp() THEN 'stale'
	         ELSE 'current'
	       END,s.matches,
	       coalesce((SELECT jsonb_agg(jsonb_build_object(
	         'caseId',p.case_id,'caseLabel',p.waiting_list_ref,'bookingId',p.booking_id,'caseVersion',p.case_version,'taskId',p.task_id,
	         'taskState',p.task_state,'fundingStatus',p.funding_status,'dueAt',p.due_at,'owner',p.owner,
	         'holdReason',p.hold_reason,'permittedActions',p.permitted_actions) ORDER BY p.due_at,p.task_id) FROM page p),'[]'::jsonb)
	FROM chosen s
`

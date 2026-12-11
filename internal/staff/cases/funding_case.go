package cases

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"net/http"
	"strconv"
	"time"

	"github.com/nyashahama/casebaton/internal/staff/core"
)

type fundingCaseFacts struct {
	CaseID         string    `json:"caseId"`
	CaseLabel      string    `json:"caseLabel"`
	CaseVersion    int64     `json:"caseVersion"`
	BookingID      string    `json:"bookingId,omitempty"`
	OpeningID      string    `json:"openingId,omitempty"`
	OpeningVersion int64     `json:"openingVersion,omitempty"`
	BookingDate    string    `json:"bookingDate,omitempty"`
	StartsAt       time.Time `json:"startsAt,omitzero"`
	PlanID         *string   `json:"planId"`
	ProviderID     *string   `json:"providerId"`
	Procedure      string    `json:"procedure"`
	Side           string    `json:"side"`
	TaskID         *string   `json:"taskId"`
	TaskState      *string   `json:"taskState"`
	FundingStatus  string    `json:"fundingStatus"`
	HoldReason     *string   `json:"holdReason"`
	HoldOwner      *string   `json:"holdOwner"`
	SessionID      string    `json:"-"`
	PolicyID       *string   `json:"-"`
}

func CaseDetail(r *http.Request, tx *sql.Tx, a core.Actor) (core.Reply, error) {
	ctx := r.Context()
	caseID := r.PathValue("case")
	if err := core.RequireCase(ctx, tx, a, "view_case", caseID); err != nil {
		return core.Reply{}, err
	}
	if err := core.HoldCaseAccess(ctx, tx, a, "view_case", caseID); err != nil {
		return core.Reply{}, err
	}
	var booking any
	query := r.URL.Query()
	includeWork := query.Has("includeWork")
	if includeWork {
		if len(query["includeWork"]) != 1 || query.Get("includeWork") != "true" {
			return core.Reply{}, core.Problem(http.StatusBadRequest, "invalid_case_work_request")
		}
		allowed, err := core.HasFacility(ctx, tx, a, "view_case")
		if err != nil {
			return core.Reply{}, err
		}
		if !allowed {
			return core.Reply{}, core.Problem(http.StatusForbidden, "not_permitted")
		}
	}
	opening := query.Get("openingId")
	if query.Has("openingId") && (len(query["openingId"]) != 1 || !core.UUIDPattern.MatchString(opening) || query.Has("bookingId")) {
		return core.Reply{}, core.Problem(400, "invalid_funding_target")
	}
	if id := query.Get("bookingId"); id != "" {
		if !core.UUIDPattern.MatchString(id) {
			return core.Reply{}, core.Problem(404, "not_found")
		}
		booking = id
	}
	canVerify, err := core.Allowed(ctx, tx, a, "verify_funding", "case", caseID)
	if err != nil {
		return core.Reply{}, err
	}
	facts, evidence, err := readFundingTarget(ctx, tx, a, caseID, booking, opening, canVerify)
	if errors.Is(err, sql.ErrNoRows) && opening == "" && booking == nil {
		facts, evidence, err = readUnbookedCase(ctx, tx, a, caseID, canVerify)
	}
	if errors.Is(err, sql.ErrNoRows) {
		return core.Reply{}, core.Problem(404, "not_found")
	}
	if err != nil {
		return core.Reply{}, err
	}
	var work json.RawMessage
	if includeWork {
		work, err = readCaseWork(ctx, tx, a, caseID)
		if err != nil {
			return core.Reply{}, err
		}
	}
	actions := []string{"view_case"}
	if canVerify && (facts.BookingID != "" || facts.OpeningID != "") {
		actions = append(actions, "verify_funding")
	}
	if err := core.AuditAccess(r, tx, a, "case", "allowed"); err != nil {
		return core.Reply{}, err
	}
	header := make(http.Header)
	header.Set("ETag", strconv.Quote(strconv.FormatInt(facts.CaseVersion, 10)))
	return core.Reply{Status: http.StatusOK, Header: header, Body: struct {
		fundingCaseFacts
		PermittedActions []string        `json:"permittedActions"`
		Evidence         json.RawMessage `json:"evidence"`
		Work             json.RawMessage `json:"work,omitempty"`
	}{facts, actions, evidence, work}}, nil
}

func readCaseWork(ctx context.Context, tx *sql.Tx, a core.Actor, caseID string) (json.RawMessage, error) {
	var work []byte
	err := tx.QueryRowContext(ctx, `
		SELECT jsonb_build_object(
			'hasTasks', EXISTS (SELECT FROM work_task WHERE (facility_id,case_id)=($1,$2)),
			'assignments', coalesce((
				SELECT jsonb_agg(jsonb_build_object('duty',ca.duty,'name',`+core.DisplayNameSQL("s")+`)
				                 ORDER BY ca.duty,s.subject,s.id)
				FROM case_assignment ca
				JOIN staff s ON (s.facility_id,s.id)=(ca.facility_id,ca.staff_id)
				WHERE (ca.facility_id,ca.case_id)=($1,$2) AND ca.ended_at IS NULL
				  AND s.inactive_at IS NULL AND ca.duty IN ('clinical','funding')
			),'[]'::jsonb)
		)
	`, a.FacilityID, caseID).Scan(&work)
	return work, err
}

func readFundingTarget(ctx context.Context, tx *sql.Tx, a core.Actor, caseID string, bookingID any, openingID string, includeEvidence bool) (fundingCaseFacts, json.RawMessage, error) {
	if openingID != "" {
		return readOpeningFunding(ctx, tx, a, caseID, openingID, includeEvidence)
	}
	return readFundingCase(ctx, tx, a, caseID, bookingID, includeEvidence)
}

func readFundingCase(ctx context.Context, tx *sql.Tx, a core.Actor, caseID string, bookingID any, includeEvidence bool) (fundingCaseFacts, json.RawMessage, error) {
	var f fundingCaseFacts
	var evidence []byte
	err := tx.QueryRowContext(ctx, fundingCaseSQL, a.FacilityID, caseID, bookingID, includeEvidence, a.FacilityCode).
		Scan(&f.CaseID, &f.CaseLabel, &f.CaseVersion, &f.BookingID, &f.BookingDate, &f.StartsAt, &f.PlanID, &f.ProviderID, &f.Procedure, &f.Side,
			&f.TaskID, &f.TaskState, &f.FundingStatus, &f.HoldReason, &f.HoldOwner, &f.SessionID, &f.PolicyID, &evidence)
	return f, evidence, err
}

func readUnbookedCase(ctx context.Context, tx *sql.Tx, a core.Actor, caseID string, includeEvidence bool) (fundingCaseFacts, json.RawMessage, error) {
	var f fundingCaseFacts
	var evidence []byte
	err := tx.QueryRowContext(ctx, `
		SELECT c.id,c.waiting_list_ref,c.version,
		       c.plan_ref,c.procedure_code,c.side,'needs_verification','booking_not_current',sc.policy_id,
		       CASE WHEN $3::boolean THEN coalesce((
		         SELECT jsonb_agg(jsonb_build_object('evidenceId',e.id,'status',e.status,'issuer',e.issuer,
		           'sourceRef',coalesce(e.item_ref,o.source_locator),'observedAt',o.observed_at,
		           'scope',jsonb_build_object('facilityId',$4::text,'planId',e.plan_ref,'providerId',p.source_ref,
		             'procedure',e.procedure_code,'side',e.side,'validFrom',lower(e.valid_dates),
		             'validThrough',upper(e.valid_dates)-1)) ORDER BY e.recorded_at DESC,e.id)
		         FROM readiness_evidence e
		         JOIN source_observation o ON (o.facility_id,o.id)=(e.facility_id,e.source_observation_id)
		         LEFT JOIN facility_resource p ON (p.facility_id,p.id)=(e.facility_id,e.provider_id)
		         WHERE (e.facility_id,e.case_id,e.kind)=($1,c.id,'funding')
		           AND e.booking_id IS NULL AND e.opening_id IS NULL
		       ),'[]'::jsonb) ELSE '[]'::jsonb END
		FROM operative_case c
		LEFT JOIN site_control sc ON sc.facility_id=c.facility_id
		WHERE (c.facility_id,c.id)=($1,$2)
	`, a.FacilityID, caseID, includeEvidence, a.FacilityCode).
		Scan(&f.CaseID, &f.CaseLabel, &f.CaseVersion,
			&f.PlanID, &f.Procedure, &f.Side, &f.FundingStatus, &f.HoldReason, &f.PolicyID, &evidence)
	return f, evidence, err
}

// Read one current booking and its scoped proof in the same snapshot as the case version.
const fundingCaseSQL = `
	WITH facts AS (
		SELECT c.id AS case_id,c.waiting_list_ref,c.version,b.id AS booking_id,c.plan_ref,c.procedure_code,c.side,
		       o.session_id,lower(o.slot) AS starts_at,
		       (lower(o.slot) AT TIME ZONE f.timezone)::date AS booking_date,
		       provider.source_ref AS provider_ref,task.task_id,task.task_state,
		       coalesce(task.funding_status,'needs_verification') AS funding_status,
		       sc.policy_id,
		       coalesce(issue.reason, CASE
		         WHEN o.disposition <> 'booked' THEN 'booking_not_current'
		         WHEN (c.procedure_code,c.side) IS DISTINCT FROM (o.listed_procedure,o.listed_side)
		              THEN 'procedure_or_side_changed'
		         WHEN NOT ep.active OR src.list_max_age IS NULL OR source.observed_at > clock_timestamp()
		              OR source.observed_at + src.list_max_age <= clock_timestamp() THEN 'source_stale'
		       END) AS hold_reason,
		       coalesce(issue_owner.subject,source_owner.subject) AS hold_owner
		FROM operative_case c
		JOIN facility f ON f.id=c.facility_id
		JOIN booking b ON (b.facility_id,b.case_id)=(c.facility_id,c.id)
		JOIN booking_observation o ON (o.facility_id,o.id)=(b.facility_id,b.current_observation_id)
		JOIN source_observation source ON (source.facility_id,source.id)=(o.facility_id,o.source_observation_id)
		JOIN source_epoch ep ON (ep.facility_id,ep.id)=(source.facility_id,source.epoch_id)
		JOIN source_system src ON (src.facility_id,src.id)=(ep.facility_id,ep.source_id)
		JOIN staff source_owner ON (source_owner.facility_id,source_owner.id)=(src.facility_id,src.owner_id)
		LEFT JOIN facility_resource provider ON (provider.facility_id,provider.id)=(o.facility_id,o.surgeon_id)
		LEFT JOIN site_control sc ON sc.facility_id=c.facility_id
		LEFT JOIN funding_worklist task ON (task.facility_id,task.case_id,task.booking_id)=(c.facility_id,c.id,b.id)
		LEFT JOIN LATERAL (
			SELECT i.reason,i.owner_id FROM source_issue i
			WHERE (i.facility_id,i.session_id)=(o.facility_id,o.session_id) AND i.resolved_at IS NULL
			  AND (i.booking_id IS NULL OR i.booking_id=b.id)
			ORDER BY i.opened_at DESC,i.id LIMIT 1
		) issue ON true
		LEFT JOIN staff issue_owner ON (issue_owner.facility_id,issue_owner.id)=(o.facility_id,issue.owner_id)
		WHERE (c.facility_id,c.id)=($1,$2) AND ($3::uuid IS NULL OR b.id=$3)
		ORDER BY (o.disposition='booked') DESC,(lower(o.slot)>=statement_timestamp()) DESC,lower(o.slot),b.id LIMIT 1
	)
	SELECT f.case_id,f.waiting_list_ref,f.version,f.booking_id,f.booking_date::text,f.starts_at,f.plan_ref,f.provider_ref,
	       f.procedure_code,f.side,f.task_id,f.task_state,f.funding_status,f.hold_reason,
	       CASE WHEN f.hold_reason IS NOT NULL THEN f.hold_owner END,
	       f.session_id,f.policy_id,
	       CASE WHEN $4::boolean THEN coalesce((
	         SELECT jsonb_agg(jsonb_build_object('evidenceId',e.id,'status',e.status,'issuer',e.issuer,
	           'sourceRef',coalesce(e.item_ref,o.source_locator),'observedAt',o.observed_at,
	           'scope',jsonb_build_object('facilityId',$5::text,'planId',e.plan_ref,'providerId',p.source_ref,
	             'procedure',e.procedure_code,'side',e.side,'validFrom',lower(e.valid_dates),
	             'validThrough',upper(e.valid_dates)-1)) ORDER BY e.recorded_at DESC,e.id)
	         FROM readiness_evidence e
	         JOIN source_observation o ON (o.facility_id,o.id)=(e.facility_id,e.source_observation_id)
	         LEFT JOIN facility_resource p ON (p.facility_id,p.id)=(e.facility_id,e.provider_id)
	         WHERE (e.facility_id,e.case_id,e.kind)=($1,f.case_id,'funding')
	           AND (e.booking_id=f.booking_id OR (e.booking_id IS NULL AND e.opening_id IS NULL))
	       ),'[]'::jsonb) ELSE '[]'::jsonb END
	FROM facts f
`

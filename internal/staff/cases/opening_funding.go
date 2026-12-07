package cases

import (
	"context"
	"database/sql"
	"encoding/json"

	"github.com/nyashahama/casebaton/internal/staff/core"
)

// The opening is the funding context. Keep the original booking's task and evidence separate.
func readOpeningFunding(ctx context.Context, tx *sql.Tx, a core.Actor, caseID, openingID string, includeEvidence bool) (fundingCaseFacts, json.RawMessage, error) {
	var f fundingCaseFacts
	var evidence []byte
	err := tx.QueryRowContext(ctx, `
		SELECT c.id,c.waiting_list_ref,c.version,o.id,o.version,o.service_date::text,lower(o.slot),
		       c.plan_ref,o.provider_ref,c.procedure_code,c.side,t.task_id,
		       CASE WHEN o.hold_reason IS NOT NULL AND t.task_state='resolved' THEN 'open' ELSE t.task_state END,
		       CASE WHEN o.hold_reason IS NULL THEN coalesce(t.funding_status,'needs_verification')
		            ELSE 'needs_verification' END,
		       o.hold_reason,CASE WHEN o.hold_reason IS NOT NULL THEN owner.subject END,o.session_id,sc.policy_id,
		       CASE WHEN $4::boolean THEN coalesce((
		           SELECT jsonb_agg(jsonb_build_object('evidenceId',e.id,'status',e.status,'issuer',e.issuer,
		               'sourceRef',coalesce(e.item_ref,obs.source_locator),'observedAt',obs.observed_at,
		               'scope',jsonb_build_object('facilityId',$5::text,'planId',e.plan_ref,'providerId',provider.source_ref,
		                   'procedure',e.procedure_code,'side',e.side,'validFrom',lower(e.valid_dates),
		                   'validThrough',upper(e.valid_dates)-1)) ORDER BY e.recorded_at DESC,e.id)
		           FROM readiness_evidence e
		           JOIN source_observation obs ON (obs.facility_id,obs.id)=(e.facility_id,e.source_observation_id)
		           LEFT JOIN facility_resource provider ON (provider.facility_id,provider.id)=(e.facility_id,e.provider_id)
		           WHERE (e.facility_id,e.case_id,e.opening_id,e.kind)=(c.facility_id,c.id,o.id,'funding')
		       ),'[]'::jsonb) ELSE '[]'::jsonb END
		FROM operative_case c JOIN opening_review o ON o.facility_id=c.facility_id AND o.id=$3
		JOIN staff owner ON (owner.facility_id,owner.id)=(o.facility_id,o.owner_id)
		LEFT JOIN site_control sc ON sc.facility_id=c.facility_id
		LEFT JOIN funding_worklist t ON (t.facility_id,t.case_id,t.opening_id)=(c.facility_id,c.id,o.id)
		WHERE (c.facility_id,c.id)=($1,$2)
	`, a.FacilityID, caseID, openingID, includeEvidence, a.FacilityCode).
		Scan(&f.CaseID, &f.CaseLabel, &f.CaseVersion, &f.OpeningID, &f.OpeningVersion, &f.BookingDate, &f.StartsAt,
			&f.PlanID, &f.ProviderID, &f.Procedure, &f.Side, &f.TaskID, &f.TaskState, &f.FundingStatus,
			&f.HoldReason, &f.HoldOwner, &f.SessionID, &f.PolicyID, &evidence)
	return f, evidence, err
}

func ensureOpeningFundingTask(ctx context.Context, tx *sql.Tx, a core.Actor, facts fundingCaseFacts) (string, error) {
	if facts.TaskID != nil {
		return *facts.TaskID, nil
	}
	// The case lock makes the first funding decision create exactly one task.
	var taskID string
	err := tx.QueryRowContext(ctx, `
		INSERT INTO work_task (facility_id,case_id,requirement_kind,context_kind,opening_id,owner_staff_id,due_at,changed_by)
		SELECT $1,$2,'funding','opening',id,$4,usable_until,$4 FROM opening WHERE (facility_id,id)=($1,$3)
		RETURNING id
	`, a.FacilityID, facts.CaseID, facts.OpeningID, a.StaffID).Scan(&taskID)
	return taskID, err
}

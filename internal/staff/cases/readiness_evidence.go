package cases

import (
	"bytes"
	"database/sql"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strings"
	"time"

	"github.com/nyashahama/casebaton/internal/staff/core"
)

const ReadinessOperation = "record_readiness_evidence"

func readinessCapability(kind string) string {
	switch kind {
	case "clinical", "anaesthesia", "resources":
		return "verify_" + kind
	default:
		return ""
	}
}

// Keep funding's request and receipt contract. Other readiness kinds have separate grants.
func RecordCaseEvidence(r *http.Request, tx *sql.Tx, a core.Actor) (core.Reply, error) {
	const maxBody = 64 << 10
	data, err := io.ReadAll(io.LimitReader(r.Body, maxBody+1))
	if err != nil {
		return core.Reply{}, core.Problem(400, "invalid_body")
	}
	r.Body = io.NopCloser(bytes.NewReader(data))
	var header struct{ Kind string }
	if len(data) <= maxBody && json.Unmarshal(data, &header) == nil && readinessCapability(header.Kind) != "" {
		return recordReadinessEvidence(r, tx, a)
	}
	return RecordEvidence(r, tx, a)
}

func readinessProof(input FundingSubmission, facility string) bool {
	if readinessCapability(input.Kind) == "" || input.Scope.FacilityID != facility || input.Scope.PlanID != "" ||
		input.ObservedAt.IsZero() ||
		(input.BookingID != "" && !core.UUIDPattern.MatchString(input.BookingID)) ||
		(input.OpeningID != "" && (input.BookingID != "" || !core.UUIDPattern.MatchString(input.OpeningID) || input.OpeningVersion < 1)) ||
		(input.OpeningID == "" && input.OpeningVersion != 0) {
		return false
	}
	switch input.Status {
	case "verified", "unavailable", "denied", "withdrawn", "needs_review":
	default:
		return false
	}
	for _, value := range []string{input.Issuer, input.SourceRef, input.Scope.ProviderID, input.Scope.Procedure, input.Scope.Side} {
		if !core.ValidKey(value) {
			return false
		}
	}
	from, fromErr := time.Parse(time.DateOnly, input.Scope.ValidFrom)
	through, throughErr := time.Parse(time.DateOnly, input.Scope.ValidThrough)
	return fromErr == nil && throughErr == nil && from.Year() > 0 && !through.Before(from)
}

func recordReadinessEvidence(r *http.Request, tx *sql.Tx, a core.Actor) (core.Reply, error) {
	caseID := strings.ToLower(r.PathValue("case"))
	var input FundingSubmission
	if err := core.ReadCommandBody(r, &input); err != nil {
		return core.Reply{}, err
	}
	if err := core.RequireCase(r.Context(), tx, a, readinessCapability(input.Kind), caseID); err != nil {
		return core.Reply{}, err
	}
	version, err := core.ExpectedVersion(r)
	if err != nil {
		return core.Reply{}, err
	}
	if !readinessProof(input, a.FacilityCode) {
		return core.Reply{}, core.Problem(422, "invalid_readiness_proof")
	}
	input.BookingID = strings.ToLower(input.BookingID)
	input.OpeningID = strings.ToLower(input.OpeningID)
	input.ObservedAt = input.ObservedAt.UTC()
	intent := struct {
		CaseID  string
		Version int64
		Input   FundingSubmission
	}{caseID, version, input}
	authorizeReplay := func() error {
		return core.HoldCaseAccess(r.Context(), tx, a, readinessCapability(input.Kind), caseID)
	}
	return core.RunAuthorizedCommand(r, tx, a, ReadinessOperation, "readiness_evidence", intent, http.StatusOK, authorizeReplay, func() (core.CommandResult, error) {
		return applyReadinessEvidence(r, tx, a, caseID, version, input)
	})
}

type readinessTarget struct {
	Policy   string
	Epoch    string
	Provider string
	Context  string
	DueAt    time.Time
	Positive bool
}

func readReadinessTarget(r *http.Request, tx *sql.Tx, a core.Actor, caseID string, version int64, input FundingSubmission) (readinessTarget, error) {
	ctx := r.Context()
	target := readinessTarget{Context: "case"}
	var sessionID, epochID *string
	if input.OpeningID != "" {
		target.Context = "opening"
		var found bool
		if err := tx.QueryRowContext(ctx, "SELECT lock_offer_context($1,$2,NULL)", input.OpeningID, caseID).Scan(&found); err != nil {
			return target, err
		}
		if !found {
			return target, core.Problem(404, "not_found")
		}
	} else if input.BookingID != "" {
		target.Context = "booking"
		if err := tx.QueryRowContext(ctx, "SELECT lock_funding_list($1,$2,'')", caseID, input.BookingID).Scan(&sessionID); err != nil {
			return target, err
		}
		if sessionID == nil {
			return target, core.Problem(422, "booking_not_current")
		}
	}
	if err := tx.QueryRowContext(ctx, "SELECT lock_readiness_source($1)", input.Issuer).Scan(&epochID); err != nil {
		return target, err
	}
	if epochID == nil {
		return target, core.Problem(422, "unapproved_readiness_issuer")
	}
	target.Epoch = *epochID
	var current int64
	var procedure, side string
	if err := tx.QueryRowContext(ctx, `
		SELECT version,procedure_code,side FROM operative_case WHERE (facility_id,id)=($1,$2) FOR UPDATE
	`, a.FacilityID, caseID).Scan(&current, &procedure, &side); err != nil {
		return target, err
	}
	if err := core.RequireCase(ctx, tx, a, readinessCapability(input.Kind), caseID); err != nil {
		return target, err
	}
	if version != current {
		return target, core.Problem(412, "version_changed")
	}
	if procedure != input.Scope.Procedure || side != input.Scope.Side {
		return target, core.Problem(422, "readiness_scope_changed")
	}

	serviceDate := input.Scope.ValidFrom
	if target.Context != "case" {
		facts, _, err := readFundingTarget(ctx, tx, a, caseID, input.BookingID, input.OpeningID, false)
		if errors.Is(err, sql.ErrNoRows) {
			return target, core.Problem(404, "not_found")
		}
		if err != nil {
			return target, err
		}
		if input.OpeningID != "" && input.OpeningVersion != facts.OpeningVersion {
			return target, core.Problem(412, "opening_version_changed")
		}
		if sessionID != nil && facts.SessionID != *sessionID {
			return target, core.Problem(412, "booking_context_changed")
		}
		if facts.HoldReason != nil {
			return target, core.Problem(422, *facts.HoldReason)
		}
		if facts.ProviderID == nil || *facts.ProviderID != input.Scope.ProviderID {
			return target, core.Problem(422, "readiness_scope_changed")
		}
		serviceDate = facts.BookingDate
		target.DueAt = facts.StartsAt
		if input.OpeningID != "" {
			if err := tx.QueryRowContext(ctx, "SELECT usable_until FROM opening WHERE (facility_id,id)=($1,$2)",
				a.FacilityID, input.OpeningID).Scan(&target.DueAt); err != nil {
				return target, err
			}
		}
	} else {
		target.DueAt = input.ObservedAt
	}
	var sourceOK, inDate, fresh, future bool
	err := tx.QueryRowContext(ctx, `
		SELECT p.id,provider.id,
		       coalesce(jsonb_typeof(p.rules->'readinessIssuers'->$3)='array' AND p.rules->'readinessIssuers'->$3 ? $4,false),
		       daterange($5::date,$6::date,'[]') @> $7::date,
		       EXISTS (
		          SELECT FROM jsonb_to_recordset(p.rules->'candidateReview'->'requirements') rule(kind text,"maxAgeHours" integer)
		          WHERE rule.kind=$3 AND rule."maxAgeHours" BETWEEN 1 AND 8760
		            AND $8::timestamptz+make_interval(hours=>rule."maxAgeHours")>clock_timestamp()
		       ),
		       $8::timestamptz>clock_timestamp()
		FROM site_control sc JOIN site_policy p ON (p.facility_id,p.id)=(sc.facility_id,sc.policy_id)
		JOIN facility_resource provider ON (provider.facility_id,provider.resource_kind,provider.source_ref)=(sc.facility_id,'surgeon',$2)
		WHERE sc.facility_id=$1
	`, a.FacilityID, input.Scope.ProviderID, input.Kind, input.Issuer, input.Scope.ValidFrom,
		input.Scope.ValidThrough, serviceDate, input.ObservedAt).Scan(&target.Policy, &target.Provider, &sourceOK, &inDate, &fresh, &future)
	if errors.Is(err, sql.ErrNoRows) {
		return target, core.Problem(422, "readiness_policy_or_provider_missing")
	}
	if err != nil {
		return target, err
	}
	if !sourceOK {
		return target, core.Problem(422, "unapproved_readiness_issuer")
	}
	if !fresh || future {
		return target, core.Problem(422, "readiness_observation_stale")
	}
	if !inDate {
		return target, core.Problem(422, "readiness_date_mismatch")
	}
	target.Positive = input.Status == "verified"
	return target, nil
}

func applyReadinessEvidence(r *http.Request, tx *sql.Tx, a core.Actor, caseID string, version int64, input FundingSubmission) (core.CommandResult, error) {
	ctx := r.Context()
	target, err := readReadinessTarget(r, tx, a, caseID, version, input)
	if err != nil {
		return core.CommandResult{}, err
	}
	var evidence, taskID string
	var taskState string
	err = tx.QueryRowContext(ctx, `
		WITH previous AS (
		    SELECT e.id,e.source_observation_id FROM readiness_evidence e
		    JOIN source_observation obs ON (obs.facility_id,obs.id)=(e.facility_id,e.source_observation_id)
		    WHERE (e.facility_id,e.case_id,e.kind)=($1,$6,$8)
		      AND e.booking_id IS NOT DISTINCT FROM nullif($7::text,'')::uuid
		      AND e.opening_id IS NOT DISTINCT FROM nullif($9::text,'')::uuid
		      AND NOT EXISTS (SELECT FROM readiness_evidence newer WHERE (newer.facility_id,newer.supersedes_id)=(e.facility_id,e.id))
		    ORDER BY obs.observed_at DESC,e.recorded_at DESC,e.id DESC LIMIT 1
		), proof AS (
		    INSERT INTO source_observation (facility_id,epoch_id,observation_kind,source_locator,observed_at,observed_by)
		    VALUES ($1,$2,$8,$3,$4,$5) RETURNING id
		)
		INSERT INTO readiness_evidence (facility_id,case_id,booking_id,opening_id,kind,status,issuer,verified_by,
		    source_observation_id,policy_id,procedure_code,side,provider_id,valid_dates,item_ref,supersedes_id)
		SELECT $1,$6,nullif($7::text,'')::uuid,nullif($9::text,'')::uuid,$8,$10,$11,$5,
		       proof.id,$12,$13,$14,$15,daterange($16::date,$17::date,'[]'),$3,(SELECT id FROM previous)
		FROM proof
		WHERE NOT EXISTS (
		    SELECT FROM previous p JOIN source_observation obs ON (obs.facility_id,obs.id)=($1,p.source_observation_id)
		    WHERE obs.observed_at>$4
		)
		RETURNING id
	`, a.FacilityID, target.Epoch, input.SourceRef, input.ObservedAt, a.StaffID, caseID, input.BookingID,
		input.Kind, input.OpeningID, input.Status, input.Issuer, target.Policy, input.Scope.Procedure, input.Scope.Side,
		target.Provider, input.Scope.ValidFrom, input.Scope.ValidThrough).Scan(&evidence)
	if errors.Is(err, sql.ErrNoRows) {
		return core.CommandResult{}, core.Problem(409, "newer_readiness_observation_exists")
	}
	if err != nil {
		return core.CommandResult{}, err
	}
	var evidenceForTask *string
	taskState = "open"
	if target.Positive {
		evidenceForTask = &evidence
		taskState = "resolved"
	}
	err = tx.QueryRowContext(ctx, `
		INSERT INTO work_task AS t (facility_id,case_id,requirement_kind,context_kind,booking_id,opening_id,
		       owner_staff_id,escalation_owner_id,due_at,state,evidence_id,changed_by,reason)
		SELECT $1,$2,$3,$4,nullif($5::text,'')::uuid,nullif($6::text,'')::uuid,
		       $7,c.clinical_owner_id,$8,$9,$10,$7,'readiness evidence recorded'
		FROM operative_case c WHERE (c.facility_id,c.id)=($1,$2)
		ON CONFLICT (facility_id,case_id,requirement_kind,context_kind,context_id)
		DO UPDATE SET state=excluded.state,evidence_id=excluded.evidence_id,changed_by=excluded.changed_by,reason=excluded.reason
		WHERE t.state<>'withdrawn' RETURNING id
	`, a.FacilityID, caseID, input.Kind, target.Context, input.BookingID, input.OpeningID,
		a.StaffID, target.DueAt, taskState, evidenceForTask).Scan(&taskID)
	if errors.Is(err, sql.ErrNoRows) {
		return core.CommandResult{}, core.Problem(409, "task_withdrawn")
	}
	if err != nil {
		return core.CommandResult{}, err
	}
	// Inserting the evidence already advanced the case through admit_evidence().
	err = tx.QueryRowContext(ctx, "SELECT version FROM operative_case WHERE (facility_id,id)=($1,$2)",
		a.FacilityID, caseID).Scan(&version)
	return core.CommandResult{Target: caseID + "/" + input.Kind, AuditRef: evidence, Body: map[string]any{
		"caseId": caseID, "caseVersion": version, "kind": input.Kind, "evidenceId": evidence,
		"taskId": taskID, "taskState": taskState, "status": input.Status,
	}}, err
}

func ReadinessReceipt(r *http.Request, tx *sql.Tx, a core.Actor) (core.Reply, error) {
	return core.ReadAuthorizedReceipt(r, tx, a, ReadinessOperation, func(target string) error {
		caseID, kind, ok := strings.Cut(target, "/")
		if !ok || readinessCapability(kind) == "" {
			return core.Problem(404, "not_found")
		}
		return core.HoldCaseAccess(r.Context(), tx, a, readinessCapability(kind), caseID)
	})
}

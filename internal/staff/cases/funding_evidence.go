package cases

import (
	"bytes"
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/nyashahama/casebaton/internal/staff/core"
)

const FundingOperation = "record_case_evidence"

type FundingScope struct {
	FacilityID   string `json:"facilityId"`
	PlanID       string `json:"planId"`
	ProviderID   string `json:"providerId"`
	Procedure    string `json:"procedure"`
	Side         string `json:"side"`
	ValidFrom    string `json:"validFrom"`
	ValidThrough string `json:"validThrough"`
}

type FundingSubmission struct {
	Kind           string       `json:"kind"`
	BookingID      string       `json:"bookingId"`
	OpeningID      string       `json:"openingId,omitempty"`
	OpeningVersion int64        `json:"openingVersion,omitempty"`
	Status         string       `json:"status"`
	Issuer         string       `json:"issuer"`
	SourceRef      string       `json:"sourceRef"`
	ObservedAt     time.Time    `json:"observedAt"`
	Scope          FundingScope `json:"scope"`
}

type fundingSaved struct {
	CommandID      string  `json:"commandId"`
	CaseID         string  `json:"caseId"`
	CaseVersion    int64   `json:"caseVersion"`
	EvidenceID     string  `json:"evidenceId"`
	OpeningID      string  `json:"openingId,omitempty"`
	OpeningVersion int64   `json:"openingVersion,omitempty"`
	TaskID         *string `json:"taskId"`
	TaskState      *string `json:"taskState"`
	FundingStatus  string  `json:"fundingStatus"`
	CaseURL        string  `json:"caseUrl"`
}

type fundingStoredReceipt struct {
	CaseID  string
	Version int64
	// Compare the saved request with a retry before returning its receipt.
	Digest []byte
	Result json.RawMessage
}

func RecordEvidence(r *http.Request, tx *sql.Tx, a core.Actor) (core.Reply, error) {
	ctx := r.Context()
	caseID := strings.ToLower(r.PathValue("case"))
	if err := core.RequireCase(ctx, tx, a, "verify_funding", caseID); err != nil {
		return core.Reply{}, err
	}
	key, err := core.IdempotencyKey(r)
	if err != nil {
		return core.Reply{}, err
	}
	// The key belongs to the caller across all cases. Wait before looking up a prior save.
	if _, err := tx.ExecContext(ctx, "SELECT pg_advisory_xact_lock(hashtextextended($1, 65))",
		a.FacilityID+"/"+a.StaffID+"/"+FundingOperation+"/"+key); err != nil {
		return core.Reply{}, err
	}
	prior, err := readFundingReceipt(ctx, tx, a, key)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return core.Reply{}, err
	}
	expected, versionErr := core.ExpectedVersion(r)
	input, digest, validBody := decodeFundingSubmission(r)
	if err == nil {
		if err := core.HoldCaseAccess(ctx, tx, a, "verify_funding", caseID); err != nil {
			return core.Reply{}, err
		}
		if prior.CaseID != caseID || versionErr != nil || prior.Version != expected || !validBody || !bytes.Equal(prior.Digest, digest[:]) {
			return core.Reply{}, core.Problem(409, "key_reused")
		}
		if err := core.AuditAccess(r, tx, a, "command_receipt", "allowed"); err != nil {
			return core.Reply{}, err
		}
		return core.Reply{Status: http.StatusOK, Body: prior.Result}, nil
	}
	if versionErr != nil {
		return core.Reply{}, versionErr
	}

	// Take the list lock before the case lock, just as publication does.
	var session *string
	var openingFound bool
	validProof := validBody && input.hasProof(a.FacilityCode)
	if validProof && input.OpeningID != "" {
		if err := tx.QueryRowContext(ctx, "SELECT lock_opening_funding($1,$2)", input.OpeningID, input.Issuer).Scan(&openingFound); err != nil {
			return core.Reply{}, err
		}
	} else if validProof {
		if err := tx.QueryRowContext(ctx, "SELECT lock_funding_list($1,$2,$3)", caseID, input.BookingID, input.Issuer).Scan(&session); err != nil {
			return core.Reply{}, err
		}
	}
	var current int64
	if err := tx.QueryRowContext(ctx, `
		SELECT version FROM operative_case WHERE (facility_id,id)=($1,$2) FOR UPDATE
	`, a.FacilityID, caseID).Scan(&current); err != nil {
		return core.Reply{}, err
	}
	if err := core.RequireCase(ctx, tx, a, "verify_funding", caseID); err != nil {
		return core.Reply{}, err
	}
	if expected != current {
		return core.Reply{Status: 412, Body: struct {
			core.ErrorBody
			CaseID         string `json:"caseId"`
			CurrentVersion int64  `json:"currentVersion"`
		}{core.ErrorBody{Code: "version_changed"}, caseID, current}}, nil
	}
	if !validProof {
		return fundingRequirements("missing_proof", nil)
	}
	if input.OpeningID != "" && !openingFound {
		return core.Reply{}, core.Problem(404, "not_found")
	}
	if input.OpeningID == "" && session == nil {
		return fundingRequirements("booking_not_current", nil)
	}
	facts, _, err := readFundingTarget(ctx, tx, a, caseID, input.BookingID, input.OpeningID, false)
	if errors.Is(err, sql.ErrNoRows) {
		return fundingRequirements("booking_not_current", nil)
	}
	if err != nil {
		return core.Reply{}, err
	}
	if input.OpeningID != "" && facts.OpeningVersion != input.OpeningVersion {
		return core.Reply{Status: 412, Body: struct {
			core.ErrorBody
			OpeningID             string `json:"openingId"`
			CurrentOpeningVersion int64  `json:"currentOpeningVersion"`
		}{core.ErrorBody{Code: "opening_version_changed"}, facts.OpeningID, facts.OpeningVersion}}, nil
	}
	if session != nil && (facts.SessionID != *session || facts.TaskID == nil || facts.TaskState == nil || *facts.TaskState == "withdrawn") {
		return fundingRequirements("booking_not_current", facts.HoldOwner)
	}
	if facts.TaskState != nil && *facts.TaskState == "withdrawn" {
		return fundingRequirements("funding_task_withdrawn", facts.HoldOwner)
	}
	if facts.HoldReason != nil {
		return fundingRequirements(*facts.HoldReason, facts.HoldOwner)
	}

	// The site names the funding source and the person who can recheck old proof.
	var epoch, proofOwner string
	var fresh bool
	var authorities int
	err = tx.QueryRowContext(ctx, `
		SELECT ep.id,owner.subject,($4::timestamptz <= clock_timestamp() AND
		    $4::timestamptz+authority.max_age > clock_timestamp()),count(*) OVER ()
		FROM funding_authority authority
		JOIN source_epoch ep ON (ep.facility_id,ep.source_id)=(authority.facility_id,authority.source_id) AND ep.active
		JOIN source_system s ON (s.facility_id,s.id)=(ep.facility_id,ep.source_id)
		JOIN staff owner ON (owner.facility_id,owner.id)=(s.facility_id,s.owner_id)
		WHERE (authority.facility_id,authority.policy_id,authority.issuer)=($1,$2,$3)
		ORDER BY ep.id LIMIT 1
	`, a.FacilityID, facts.PolicyID, input.Issuer, input.ObservedAt).Scan(&epoch, &proofOwner, &fresh, &authorities)
	if errors.Is(err, sql.ErrNoRows) {
		return fundingRequirements("unapproved_funding_issuer", nil)
	}
	if err != nil {
		return core.Reply{}, err
	}
	if authorities != 1 {
		return fundingRequirements("unapproved_funding_issuer", nil)
	}
	if !fresh {
		return fundingRequirements("funding_observation_stale", &proofOwner)
	}
	var provider string
	err = tx.QueryRowContext(ctx, `
		SELECT id FROM facility_resource WHERE (facility_id,resource_kind,source_ref)=($1,'surgeon',$2)
	`, a.FacilityID, input.Scope.ProviderID).Scan(&provider)
	if errors.Is(err, sql.ErrNoRows) {
		return fundingRequirements("missing_proof", &proofOwner)
	}
	if err != nil {
		return core.Reply{}, err
	}

	var taskID string
	if input.OpeningID != "" {
		taskID, err = ensureOpeningFundingTask(ctx, tx, a, facts)
		if err != nil {
			return core.Reply{}, err
		}
	} else {
		taskID = *facts.TaskID
	}
	evidence, err := insertFundingEvidence(ctx, tx, a, facts, input, epoch, provider)
	if err != nil {
		return core.Reply{}, err
	}
	// Wednesday cover is valid evidence. Only applicable cover closes Monday's task.
	if _, err := tx.ExecContext(ctx, `
		UPDATE work_task t SET state='resolved',evidence_id=$3,changed_by=$4,reason=NULL
		WHERE (t.facility_id,t.id)=($1,$2) AND funding_applies(t,$3)
	`, a.FacilityID, taskID, evidence, a.StaffID); err != nil {
		return core.Reply{}, err
	}
	facts, _, err = readFundingTarget(ctx, tx, a, caseID, input.BookingID, input.OpeningID, false)
	if err != nil {
		return core.Reply{}, err
	}
	return saveFundingReceipt(ctx, tx, a, key, expected, digest[:], facts, evidence)
}

func FundingReceipt(r *http.Request, tx *sql.Tx, a core.Actor) (core.Reply, error) {
	key, err := core.IdempotencyKey(r)
	if err != nil {
		return core.Reply{}, err
	}
	prior, err := readFundingReceipt(r.Context(), tx, a, key)
	if errors.Is(err, sql.ErrNoRows) {
		return core.Reply{}, core.Problem(404, "not_found")
	}
	if err != nil {
		return core.Reply{}, err
	}
	// A stored receipt does not grant access after a role or assignment changes.
	if err := core.RequireCase(r.Context(), tx, a, "verify_funding", prior.CaseID); err != nil {
		return core.Reply{}, err
	}
	if err := core.HoldCaseAccess(r.Context(), tx, a, "verify_funding", prior.CaseID); err != nil {
		return core.Reply{}, err
	}
	if err := core.AuditAccess(r, tx, a, "command_receipt", "allowed"); err != nil {
		return core.Reply{}, err
	}
	return core.Reply{Status: http.StatusOK, Body: prior.Result}, nil
}

func decodeFundingSubmission(r *http.Request) (FundingSubmission, [sha256.Size]byte, bool) {
	var input FundingSubmission
	var digest [sha256.Size]byte
	const maxBody = 64 << 10
	data, err := io.ReadAll(io.LimitReader(r.Body, maxBody+1))
	if err != nil || len(data) > maxBody || !utf8.Valid(data) {
		return input, digest, false
	}
	decoder := json.NewDecoder(bytes.NewReader(data))
	decoder.DisallowUnknownFields()
	if decoder.Decode(&input) != nil || decoder.Decode(new(any)) != io.EOF {
		return input, digest, false
	}
	input.BookingID = strings.ToLower(input.BookingID)
	input.OpeningID = strings.ToLower(input.OpeningID)
	input.ObservedAt = input.ObservedAt.UTC()
	// Hash the parsed request so whitespace and JSON field order do not affect retries.
	canonical, err := json.Marshal(input)
	if err != nil {
		return input, digest, false
	}
	return input, sha256.Sum256(canonical), true
}

func (s FundingSubmission) hasProof(facility string) bool {
	if s.Kind != "funding" || s.Status != "approved" || s.ObservedAt.IsZero() ||
		s.Scope.FacilityID != facility {
		return false
	}
	// Booking requests keep their original body and digest. An opening also pins its version.
	if s.OpeningID != "" {
		if s.BookingID != "" || !core.UUIDPattern.MatchString(s.OpeningID) || s.OpeningVersion < 1 {
			return false
		}
	} else if s.OpeningVersion != 0 || !core.UUIDPattern.MatchString(s.BookingID) {
		return false
	}
	for _, value := range []string{s.Issuer, s.SourceRef, s.Scope.PlanID, s.Scope.ProviderID, s.Scope.Procedure, s.Scope.Side} {
		if strings.TrimSpace(value) == "" || len(value) > 512 || strings.IndexByte(value, 0) >= 0 {
			return false
		}
	}
	from, fromErr := time.Parse(time.DateOnly, s.Scope.ValidFrom)
	through, throughErr := time.Parse(time.DateOnly, s.Scope.ValidThrough)
	return fromErr == nil && throughErr == nil && from.Year() > 0 && !through.Before(from)
}

func fundingRequirements(reason string, owner *string) (core.Reply, error) {
	return core.Reply{Status: 422, Body: struct {
		core.ErrorBody
		Reason string  `json:"reason"`
		Owner  *string `json:"owner"`
	}{core.ErrorBody{Code: "requirements_unmet"}, reason, owner}}, nil
}

func insertFundingEvidence(ctx context.Context, tx *sql.Tx, a core.Actor, facts fundingCaseFacts, input FundingSubmission, epoch, provider string) (string, error) {
	var evidence string
	err := tx.QueryRowContext(ctx, `
		WITH proof AS (
			INSERT INTO source_observation (facility_id,epoch_id,observation_kind,source_locator,observed_at,observed_by)
			VALUES ($1,$2,'funding',$3,$4,$5) RETURNING id
		)
		INSERT INTO readiness_evidence (facility_id,case_id,booking_id,opening_id,kind,status,issuer,verified_by,
		    source_observation_id,policy_id,procedure_code,side,plan_ref,provider_id,valid_dates,item_ref)
		SELECT $1,$6,nullif($7::text,'')::uuid,nullif($17::text,'')::uuid,'funding',$8,$9,$5,
		       proof.id,$10,$11,$12,$13,$14,daterange($15::text::date,$16::text::date,'[]'),$3
		FROM proof RETURNING id
	`, a.FacilityID, epoch, input.SourceRef, input.ObservedAt, a.StaffID, facts.CaseID, facts.BookingID,
		input.Status, input.Issuer, facts.PolicyID, input.Scope.Procedure, input.Scope.Side, input.Scope.PlanID,
		provider, input.Scope.ValidFrom, input.Scope.ValidThrough, facts.OpeningID).Scan(&evidence)
	return evidence, err
}

func readFundingReceipt(ctx context.Context, tx *sql.Tx, a core.Actor, key string) (fundingStoredReceipt, error) {
	var result fundingStoredReceipt
	var raw []byte
	err := tx.QueryRowContext(ctx, `
		SELECT case_id,expected_version,request_sha256,result FROM command_receipt
		WHERE (facility_id,principal_id,operation,idempotency_key)=($1,$2,$3,$4)
	`, a.FacilityID, a.StaffID, FundingOperation, key).Scan(&result.CaseID, &result.Version, &result.Digest, &raw)
	result.Result = raw
	return result, err
}

func saveFundingReceipt(ctx context.Context, tx *sql.Tx, a core.Actor, key string, version int64, digest []byte, facts fundingCaseFacts, evidence string) (core.Reply, error) {
	result := fundingSaved{CaseID: facts.CaseID, CaseVersion: facts.CaseVersion, EvidenceID: evidence,
		TaskID: facts.TaskID, TaskState: facts.TaskState, FundingStatus: facts.FundingStatus,
		OpeningID: facts.OpeningID, OpeningVersion: facts.OpeningVersion,
		CaseURL: "/v1/facilities/" + a.FacilityCode + "/cases/" + facts.CaseID}
	if facts.OpeningID != "" {
		result.CaseURL += "?openingId=" + facts.OpeningID
	} else {
		result.CaseURL += "?bookingId=" + facts.BookingID
	}
	if err := tx.QueryRowContext(ctx, "SELECT gen_random_uuid()").Scan(&result.CommandID); err != nil {
		return core.Reply{}, err
	}
	body, err := json.Marshal(result)
	if err != nil {
		return core.Reply{}, err
	}
	var recorded []byte
	err = tx.QueryRowContext(ctx, `
		INSERT INTO command_receipt (facility_id,id,principal_id,operation,idempotency_key,request_sha256,
		    target_ref,expected_version,case_id,result)
		VALUES ($1,$2,$3,$4,$5,$6,$7::uuid::text,$8,$7,$9::jsonb) RETURNING result
	`, a.FacilityID, result.CommandID, a.StaffID, FundingOperation, key, digest, facts.CaseID, version, body).Scan(&recorded)
	if err != nil {
		return core.Reply{}, err
	}
	if _, err := tx.ExecContext(ctx, `
		INSERT INTO audit_event (facility_id,principal_id,purpose,action,object_kind,object_ref,outcome,command_id,correlation_id)
		VALUES ($1,$2,'verify funding',$3,'case',$4,'recorded',$5,$5)
	`, a.FacilityID, a.StaffID, FundingOperation, facts.CaseID, result.CommandID); err != nil {
		return core.Reply{}, err
	}
	return core.Reply{Status: http.StatusOK, Body: json.RawMessage(recorded)}, nil
}

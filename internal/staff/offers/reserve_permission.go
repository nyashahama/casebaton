package offers

import (
	"database/sql"
	"encoding/json"
	"errors"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/nyashahama/casebaton/internal/staff/core"
)

const ReserveOperation = "record_reserve_permission"

type reserveSubmission struct {
	Decision           string `json:"decision"`
	RespondentRef      string `json:"respondentRef"`
	AuthorityRef       string `json:"authorityRef"`
	Channel            string `json:"channel"`
	VerifiedChannelRef string `json:"verifiedChannelRef"`
	PreferredFrom      string `json:"preferredFrom"`
	PreferredThrough   string `json:"preferredThrough"`
	RestrictionsRef    string `json:"restrictionsRef"`
}

type reserveChoice struct {
	CaseID            string `json:"caseId"`
	CaseVersion       int64  `json:"caseVersion"`
	PermissionID      string `json:"permissionId,omitempty"`
	PermissionVersion int    `json:"permissionVersion,omitempty"`
	Decision          string `json:"decision"`
	Channel           string `json:"channel,omitempty"`
	PreferredFrom     string `json:"preferredFrom,omitempty"`
	PreferredThrough  string `json:"preferredThrough,omitempty"`
}

func validReserveChoice(input *reserveSubmission) bool {
	// Save references to the hospital's checks. The hospital keeps the actual contact details.
	for _, ref := range []*string{&input.RespondentRef, &input.AuthorityRef, &input.VerifiedChannelRef, &input.RestrictionsRef} {
		// A reference may be empty here; the required ones are checked below.
		if !core.CleanReference(ref) && *ref != "" {
			return false
		}
	}
	if input.RespondentRef == "" || input.AuthorityRef == "" {
		return false
	}
	if input.Decision == "withdrawn" {
		return input.Channel == "" && input.VerifiedChannelRef == "" && input.PreferredFrom == "" &&
			input.PreferredThrough == "" && input.RestrictionsRef == ""
	}
	if input.Decision != "opted_in" || input.VerifiedChannelRef == "" {
		return false
	}
	switch input.Channel {
	case "phone", "in_person", "approved_message":
	default:
		return false
	}
	if input.PreferredFrom == "" && input.PreferredThrough == "" {
		return true
	}
	from, firstErr := time.Parse(time.DateOnly, input.PreferredFrom)
	through, lastErr := time.Parse(time.DateOnly, input.PreferredThrough)
	return firstErr == nil && lastErr == nil && from.Year() > 0 && !through.Before(from)
}

func RecordReservePermission(r *http.Request, tx *sql.Tx, a core.Actor) (core.Reply, error) {
	caseID := strings.ToLower(r.PathValue("case"))
	if err := core.RequireFacilityCommand(r, tx, a, ReserveOperation); err != nil {
		return core.Reply{}, err
	}
	// Hold the case and recheck its scope before serving a retry or recording a new revision.
	if err := core.RequireCase(r.Context(), tx, a, "view_case", caseID); err != nil {
		return core.Reply{}, err
	}
	var lockedCase string
	err := tx.QueryRowContext(r.Context(), "SELECT id FROM operative_case WHERE (facility_id,id)=($1,$2) FOR UPDATE",
		a.FacilityID, caseID).Scan(&lockedCase)
	if errors.Is(err, sql.ErrNoRows) {
		return core.Reply{}, core.Problem(http.StatusNotFound, "not_found")
	}
	if err != nil {
		return core.Reply{}, err
	}
	if err := core.RequireCase(r.Context(), tx, a, "view_case", lockedCase); err != nil {
		return core.Reply{}, err
	}
	expected, err := core.ExpectedVersion(r)
	if err != nil {
		return core.Reply{}, err
	}
	var input reserveSubmission
	if err := core.ReadCommandBody(r, &input); err != nil {
		return core.Reply{}, err
	}
	if !validReserveChoice(&input) {
		return core.Reply{}, core.Problem(http.StatusUnprocessableEntity, "permission_evidence_required")
	}
	intent := struct {
		CaseID  string
		Version int64
		Input   reserveSubmission
	}{caseID, expected, input}
	return core.RunCommand(r, tx, a, ReserveOperation, "case", intent, func() (core.CommandResult, error) {
		result := reserveChoice{CaseID: caseID, Decision: input.Decision}
		ctx := r.Context()
		// The case version makes a concurrent opt-in and withdrawal choose one winner.
		err := tx.QueryRowContext(ctx, `
			UPDATE operative_case SET version=version+1 WHERE (facility_id,id,version)=($1,$2,$3) RETURNING version
		`, a.FacilityID, caseID, expected).Scan(&result.CaseVersion)
		if errors.Is(err, sql.ErrNoRows) {
			return core.CommandResult{}, core.Problem(http.StatusPreconditionFailed, "version_changed")
		}
		if err != nil {
			return core.CommandResult{}, err
		}
		err = tx.QueryRowContext(ctx, `
			WITH previous AS (
				SELECT id,version FROM reserve_permission WHERE (facility_id,case_id)=($1,$2)
				ORDER BY version DESC LIMIT 1
			)
			INSERT INTO reserve_permission (facility_id,case_id,version,previous_id,decision,respondent_ref,authority_ref,
			        channel,verified_channel_ref,preferred_dates,restrictions_ref,captured_by_staff_id)
			VALUES ($1,$2,coalesce((SELECT version+1 FROM previous),1),(SELECT id FROM previous),$3,$4,$5,
			        nullif($6,''),nullif($7,''),
			        CASE WHEN $8::text <> '' THEN daterange($8::text::date,$9::text::date,'[]') END,nullif($10,''),$11)
			RETURNING id,version
		`, a.FacilityID, caseID, input.Decision, input.RespondentRef, input.AuthorityRef, input.Channel,
			input.VerifiedChannelRef, input.PreferredFrom, input.PreferredThrough, input.RestrictionsRef, a.StaffID).
			Scan(&result.PermissionID, &result.PermissionVersion)
		if err != nil {
			return core.CommandResult{}, err
		}
		return core.CommandResult{Target: caseID, Body: map[string]any{
			"caseId": caseID, "caseVersion": result.CaseVersion, "permissionId": result.PermissionID,
			"permissionVersion": result.PermissionVersion, "decision": result.Decision,
		}}, nil
	})
}

// Read the latest choice and case version together. Keep the provenance references in the database.
func ReservePermissionDetail(r *http.Request, tx *sql.Tx, a core.Actor) (core.Reply, error) {
	if err := core.RequireFacilityCommand(r, tx, a, ReserveOperation); err != nil {
		return core.Reply{}, err
	}
	caseID := strings.ToLower(r.PathValue("case"))
	if !core.UUIDPattern.MatchString(caseID) {
		return core.Reply{}, core.Problem(http.StatusNotFound, "not_found")
	}
	if err := core.HoldCaseAccess(r.Context(), tx, a, "view_case", caseID); err != nil {
		return core.Reply{}, err
	}
	result := reserveChoice{CaseID: caseID}
	err := tx.QueryRowContext(r.Context(), `
		SELECT c.version,coalesce(p.decision,'not_recorded'),coalesce(p.id::text,''),coalesce(p.version,0),
		       coalesce(p.channel,''),coalesce(lower(p.preferred_dates)::text,''),
		       coalesce((upper(p.preferred_dates)-1)::text,'')
		FROM operative_case c LEFT JOIN LATERAL (
			SELECT * FROM reserve_permission WHERE (facility_id,case_id)=(c.facility_id,c.id)
			ORDER BY version DESC LIMIT 1
		) p ON true
		WHERE (c.facility_id,c.id)=($1,$2)
	`, a.FacilityID, caseID).Scan(&result.CaseVersion, &result.Decision, &result.PermissionID,
		&result.PermissionVersion, &result.Channel, &result.PreferredFrom, &result.PreferredThrough)
	if err != nil {
		return core.Reply{}, err
	}
	if err := core.AuditAccess(r, tx, a, "case", "allowed"); err != nil {
		return core.Reply{}, err
	}
	return core.Reply{Header: http.Header{"ETag": {strconv.Quote(strconv.FormatInt(result.CaseVersion, 10))}}, Body: result}, nil
}

func ReserveReceipt(r *http.Request, tx *sql.Tx, a core.Actor) (core.Reply, error) {
	reply, err := core.ReadReceipt(r, tx, a, ReserveOperation)
	if err != nil {
		return core.Reply{}, err
	}
	var choice reserveChoice
	if err := json.Unmarshal(reply.Body.(json.RawMessage), &choice); err != nil {
		return core.Reply{}, err
	}
	if err := core.HoldCaseAccess(r.Context(), tx, a, "view_case", choice.CaseID); err != nil {
		return core.Reply{}, err
	}
	return reply, nil
}

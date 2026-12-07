package offers

import (
	"context"
	"database/sql"
	"errors"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/nyashahama/casebaton/internal/staff/core"
)

const ExportCaseOperation = "export_case"
const RevokeExportOperation = "revoke_case_export"

func PrepareCaseExport(r *http.Request, tx *sql.Tx, a core.Actor) (core.Reply, error) {
	if err := core.RequireFacilityCommand(r, tx, a, ExportCaseOperation); err != nil {
		return core.Reply{}, err
	}
	caseID := strings.ToLower(r.PathValue("case"))
	if !core.UUIDPattern.MatchString(caseID) {
		return core.Reply{}, core.Problem(http.StatusNotFound, "not_found")
	}
	if err := core.HoldCaseAccess(r.Context(), tx, a, "view_case", caseID); err != nil {
		return core.Reply{}, err
	}
	var input struct {
		Purpose string `json:"purpose"`
	}
	if err := core.ReadCommandBody(r, &input); err != nil {
		return core.Reply{}, err
	}
	input.Purpose = strings.TrimSpace(input.Purpose)
	if !core.ValidReference(input.Purpose) {
		return core.Reply{}, core.Problem(http.StatusUnprocessableEntity, "export_purpose_required")
	}
	intent := struct{ CaseID, Purpose string }{caseID, input.Purpose}
	return core.RunCommand(r, tx, a, ExportCaseOperation, "case_export", intent, func() (core.CommandResult, error) {
		if err := permitExport(r.Context(), tx, a); err != nil {
			return core.CommandResult{}, err
		}
		var id string
		var expires time.Time
		err := tx.QueryRowContext(r.Context(), `
			INSERT INTO restricted_export (facility_id,requested_by,purpose,scope_ref,policy_id,expires_at)
			SELECT sc.facility_id,$2,$3,$4,sc.policy_id,statement_timestamp()+rule.retain_for
			FROM site_control sc
			JOIN retention_rule rule ON (rule.facility_id,rule.policy_id)=(sc.facility_id,sc.policy_id)
			WHERE sc.facility_id=$1 AND rule.data_class='case_export'
			  AND rule.start_event='created' AND rule.disposal_method='expire_access'
			RETURNING id,expires_at
		`, a.FacilityID, a.StaffID, input.Purpose, caseID).Scan(&id, &expires)
		if errors.Is(err, sql.ErrNoRows) {
			return core.CommandResult{}, core.Problem(http.StatusConflict, "export_retention_required")
		}
		return core.CommandResult{Target: id, Body: map[string]any{
			"exportId": id, "caseId": caseID, "expiresAt": expires, "version": 1,
		}}, err
	})
}

func permitExport(ctx context.Context, tx *sql.Tx, a core.Actor) error {
	if err := requireEffectsOpen(a); err != nil {
		return err
	}
	_, err := tx.ExecContext(ctx, "SELECT require_site_action($1,'export')", a.FacilityID)
	return moveStateError(err, "exports_disabled")
}

type caseExport struct {
	id, CaseID string
	expiresAt  time.Time
	revoked    bool
}

func readCaseExport(r *http.Request, tx *sql.Tx, a core.Actor, lock bool) (caseExport, error) {
	ex := caseExport{id: strings.ToLower(r.PathValue("export"))}
	if err := core.RequireFacilityCommand(r, tx, a, ExportCaseOperation); err != nil {
		return ex, err
	}
	if !core.UUIDPattern.MatchString(ex.id) {
		return ex, core.Problem(http.StatusNotFound, "not_found")
	}
	query := `
		SELECT scope_ref,expires_at,revoked_at IS NOT NULL
		FROM restricted_export WHERE (facility_id,id,requested_by)=($1,$2,$3)
	`
	if lock {
		query += " FOR UPDATE"
	}
	err := tx.QueryRowContext(r.Context(), query, a.FacilityID, ex.id, a.StaffID).Scan(&ex.CaseID, &ex.expiresAt, &ex.revoked)
	if errors.Is(err, sql.ErrNoRows) {
		return ex, core.Problem(http.StatusNotFound, "not_found")
	}
	return ex, err
}

func CaseExportDetail(r *http.Request, tx *sql.Tx, a core.Actor) (core.Reply, error) {
	ex, err := readCaseExport(r, tx, a, false)
	if err != nil {
		return core.Reply{}, err
	}
	ctx := r.Context()
	if err := core.HoldCaseAccess(ctx, tx, a, "view_case", ex.CaseID); err != nil {
		return core.Reply{}, err
	}
	if err := permitExport(ctx, tx, a); err != nil {
		return core.Reply{}, err
	}
	var procedure, side, priority string
	var waitingSince time.Time
	var version int64
	// Fetch current case facts only while the same policy still allows this export.
	err = tx.QueryRowContext(ctx, `
		SELECT c.procedure_code,c.side,c.priority,c.waiting_since,c.version
		FROM operative_case c JOIN site_control sc ON sc.facility_id=c.facility_id
		JOIN restricted_export e ON (e.facility_id,e.id,e.policy_id)=(c.facility_id,$3,sc.policy_id)
		WHERE (c.facility_id,c.id)=($1,$2) AND e.revoked_at IS NULL AND e.expires_at>clock_timestamp()
		FOR SHARE OF e
	`, a.FacilityID, ex.CaseID, ex.id).Scan(&procedure, &side, &priority, &waitingSince, &version)
	if errors.Is(err, sql.ErrNoRows) {
		return core.Reply{}, core.Problem(http.StatusGone, "export_unavailable")
	}
	if err != nil {
		return core.Reply{}, err
	}
	if err := core.AuditAccess(r, tx, a, "case_export", "allowed"); err != nil {
		return core.Reply{}, err
	}
	return core.Reply{
		Header: http.Header{"ETag": {strconv.Quote("1")}},
		Body: map[string]any{"exportId": ex.id, "caseId": ex.CaseID, "expiresAt": ex.expiresAt,
			"procedure": procedure, "side": side, "priority": priority, "waitingSince": waitingSince, "caseVersion": version},
	}, nil
}

func RevokeCaseExport(r *http.Request, tx *sql.Tx, a core.Actor) (core.Reply, error) {
	ex, err := readCaseExport(r, tx, a, false)
	if err != nil {
		return core.Reply{}, err
	}
	if err := core.HoldCaseAccess(r.Context(), tx, a, "view_case", ex.CaseID); err != nil {
		return core.Reply{}, err
	}
	expected, err := core.ExpectedVersion(r)
	if err != nil {
		return core.Reply{}, err
	}
	var input struct {
		Reason string `json:"reason"`
	}
	if err := core.ReadCommandBody(r, &input); err != nil {
		return core.Reply{}, err
	}
	input.Reason = strings.TrimSpace(input.Reason)
	if !core.ValidReference(input.Reason) {
		return core.Reply{}, core.Problem(http.StatusUnprocessableEntity, "revocation_reason_required")
	}
	intent := struct {
		ExportID, Reason string
		Version          int64
	}{ex.id, input.Reason, expected}
	return core.RunCommandWithGrant(r, tx, a, RevokeExportOperation, ExportCaseOperation, "case_export", intent, func() (core.CommandResult, error) {
		current, err := readCaseExport(r, tx, a, true)
		if err != nil {
			return core.CommandResult{}, err
		}
		version := int64(1)
		if current.revoked {
			version = 2
		}
		if expected != version {
			return core.CommandResult{}, core.Problem(http.StatusPreconditionFailed, "version_changed")
		}
		if current.revoked {
			return core.CommandResult{}, core.Problem(http.StatusConflict, "export_already_revoked")
		}
		_, err = tx.ExecContext(r.Context(), `
			UPDATE restricted_export SET revoked_at=clock_timestamp(),revocation_reason=$3 WHERE (facility_id,id)=($1,$2)
		`, a.FacilityID, ex.id, input.Reason)
		return core.CommandResult{Target: ex.id, Body: map[string]any{
			"exportId": ex.id, "caseId": ex.CaseID, "version": 2, "revoked": true,
		}}, err
	})
}

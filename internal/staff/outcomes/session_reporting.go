package outcomes

import (
	"database/sql"
	"encoding/json"
	"errors"
	"net/http"
	"strconv"
	"time"

	"github.com/nyashahama/casebaton/internal/staff/core"
)

const PrepareSessionReportOperation = "prepare_session_report"
const viewSessionReportOperation = "view_session_report"
const sessionReportMethod = "session-report/v3"

var readableSessionReportMethods = []string{"session-report/v1", "session-report/v2", sessionReportMethod}

type sessionReportInput struct {
	CohortID      string    `json:"cohortId"`
	SourceAsOf    time.Time `json:"sourceAsOf"`
	PreviousRunID string    `json:"previousRunId,omitempty"`
}

type sessionReportingPolicy struct {
	ID         string `json:"-"`
	Currency   string `json:"reportingCurrency"`
	Minimum    int    `json:"reportingMinimumCellSize"`
	Settlement *int   `json:"reportingSettlementLagDays"`
}

func loadReportingPolicy(r *http.Request, tx *sql.Tx, a core.Actor) (sessionReportingPolicy, error) {
	var policy sessionReportingPolicy
	var raw []byte
	err := tx.QueryRowContext(r.Context(), `
		SELECT p.id,p.rules FROM site_control c
		JOIN site_policy p ON (p.facility_id,p.id)=(c.facility_id,c.policy_id)
		WHERE c.facility_id=$1
	`, a.FacilityID).Scan(&policy.ID, &raw)
	if errors.Is(err, sql.ErrNoRows) {
		return policy, core.Problem(http.StatusConflict, "reporting_policy_required")
	}
	if err != nil {
		return policy, err
	}
	if json.Unmarshal(raw, &policy) != nil || policy.Minimum < 2 || policy.Settlement == nil ||
		*policy.Settlement < 0 || *policy.Settlement > 3660 || !reportCurrency(policy.Currency) {
		return policy, core.Problem(http.StatusConflict, "reporting_policy_required")
	}
	return policy, nil
}

func reportCurrency(currency string) bool {
	if len(currency) != 3 {
		return false
	}
	for _, letter := range currency {
		if letter < 'A' || letter > 'Z' {
			return false
		}
	}
	return true
}

func PrepareSessionReport(r *http.Request, tx *sql.Tx, a core.Actor) (core.Reply, error) {
	if err := core.RequireFacilityCommand(r, tx, a, PrepareSessionReportOperation); err != nil {
		return core.Reply{}, err
	}
	if err := core.RequireFacilityCommand(r, tx, a, viewSessionReportOperation); err != nil {
		return core.Reply{}, err
	}
	var input sessionReportInput
	if err := core.ReadCommandBody(r, &input); err != nil {
		return core.Reply{}, err
	}
	input.SourceAsOf = input.SourceAsOf.UTC().Truncate(time.Microsecond)
	if !core.NormalizeID(&input.CohortID, true) || !core.NormalizeID(&input.PreviousRunID, false) || input.SourceAsOf.IsZero() {
		return core.Reply{}, core.Problem(http.StatusUnprocessableEntity, "invalid_report_request")
	}
	return core.RunCommand(r, tx, a, PrepareSessionReportOperation, "session_report", input, func() (core.CommandResult, error) {
		policy, err := loadReportingPolicy(r, tx, a)
		if err != nil {
			return core.CommandResult{}, err
		}
		return saveSessionReport(r, tx, a, policy, input)
	})
}

func saveSessionReport(r *http.Request, tx *sql.Tx, a core.Actor, policy sessionReportingPolicy, input sessionReportInput) (core.CommandResult, error) {
	var result core.CommandResult
	ctx := r.Context()
	// Different idempotency keys can prepare the same cohort concurrently.
	_, err := tx.ExecContext(ctx, `
		SELECT pg_advisory_xact_lock(hashtextextended(jsonb_build_array($1::text,$2::text)::text, 190))
	`, a.FacilityID, input.CohortID)
	if err != nil {
		return result, err
	}
	var analysisCutoff, now time.Time
	var previousID, previousFingerprint string
	var previousSource *time.Time
	var previousRevision int
	err = tx.QueryRowContext(ctx, `
		SELECT c.analysis_cutoff_at,clock_timestamp(),coalesce(r.id::text,''),coalesce(r.fingerprint,''),
		       r.source_as_of,coalesce(r.revision,0)
		FROM reporting_cohort c LEFT JOIN LATERAL (
			SELECT id,revision,source_as_of,
			       CASE WHEN (`+reportMethodNameSQL+`)=ANY($3::text[]) THEN split_part(method_ref,'/',4) END AS fingerprint
			FROM report_run
			WHERE (facility_id,cohort_id)=(c.facility_id,c.id)
			ORDER BY revision DESC LIMIT 1
		) r ON true WHERE (c.facility_id,c.id)=($1,$2)
	`, a.FacilityID, input.CohortID, readableSessionReportMethods).Scan(&analysisCutoff, &now, &previousID,
		&previousFingerprint, &previousSource, &previousRevision)
	if errors.Is(err, sql.ErrNoRows) {
		return result, core.Problem(http.StatusNotFound, "not_found")
	}
	if err != nil {
		return result, err
	}
	if previousID != input.PreviousRunID {
		return result, core.Problem(http.StatusPreconditionFailed, "report_revision_changed")
	}
	if input.SourceAsOf.Before(analysisCutoff) || input.SourceAsOf.After(now) ||
		(previousSource != nil && !input.SourceAsOf.After(*previousSource)) {
		return result, core.Problem(http.StatusUnprocessableEntity, "invalid_source_cutoff")
	}
	var runID string
	// The query checks the captured cohort and saves the run and measures under one source snapshot.
	err = tx.QueryRowContext(ctx, SaveSessionReportSQL, a.FacilityID, input.CohortID, input.SourceAsOf,
		previousRevision+1, sessionReportMethod, policy.ID, a.StaffID, policy.Currency, *policy.Settlement, previousFingerprint).
		Scan(&runID)
	if errors.Is(err, sql.ErrNoRows) {
		return result, core.Problem(http.StatusConflict, "report_cohort_changed")
	}
	if err != nil {
		return result, err
	}
	return core.CommandResult{Target: runID, Body: map[string]any{
		"runId": runID, "cohortId": input.CohortID, "revision": previousRevision + 1, "sourceAsOf": input.SourceAsOf,
	}}, nil
}

func GetSessionReport(r *http.Request, tx *sql.Tx, a core.Actor) (core.Reply, error) {
	if err := core.RequireFacilityCommand(r, tx, a, viewSessionReportOperation); err != nil {
		return core.Reply{}, err
	}
	query := r.URL.Query()
	cohortID := query.Get("cohortId")
	if len(query["cohortId"]) != 1 || !core.NormalizeID(&cohortID, true) || len(query["revision"]) > 1 {
		return core.Reply{}, core.Problem(http.StatusBadRequest, "invalid_report_query")
	}
	var revision int64
	if query.Has("revision") {
		var err error
		revision, err = strconv.ParseInt(query.Get("revision"), 10, 32)
		if err != nil || revision < 1 {
			return core.Reply{}, core.Problem(http.StatusBadRequest, "invalid_report_revision")
		}
	}
	policy, err := loadReportingPolicy(r, tx, a)
	if err != nil {
		return core.Reply{}, err
	}
	var result json.RawMessage
	err = tx.QueryRowContext(r.Context(), sessionReportDetailSQL, a.FacilityID, cohortID, revision, policy.Minimum, readableSessionReportMethods, policy.ID).Scan(&result)
	if errors.Is(err, sql.ErrNoRows) {
		return core.Reply{}, core.Problem(http.StatusNotFound, "not_found")
	}
	if err != nil {
		return core.Reply{}, err
	}
	if err := core.AuditAccess(r, tx, a, "session_report", "allowed"); err != nil {
		return core.Reply{}, err
	}
	return core.Reply{Body: result}, nil
}

func ReadSessionReportReceipt(r *http.Request, tx *sql.Tx, a core.Actor) (core.Reply, error) {
	if err := core.RequireFacilityCommand(r, tx, a, viewSessionReportOperation); err != nil {
		return core.Reply{}, err
	}
	return core.ReadReceipt(r, tx, a, PrepareSessionReportOperation)
}

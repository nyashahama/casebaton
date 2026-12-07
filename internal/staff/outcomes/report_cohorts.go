package outcomes

import (
	"database/sql"
	"encoding/json"
	"errors"
	"net/http"
	"regexp"
	"sort"
	"strings"
	"time"

	"github.com/nyashahama/casebaton/internal/staff/core"
)

const ManageReportCohortOperation = "manage_report_cohort"

var reportCohortKey = regexp.MustCompile(`^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,79}$`)

type reportCohortInput struct {
	CohortKey          string               `json:"cohortKey"`
	DefinitionRef      string               `json:"definitionRef"`
	WindowStart        string               `json:"windowStart"`
	WindowEndExclusive string               `json:"windowEndExclusive"`
	AnalysisCutoff     time.Time            `json:"analysisCutoff"`
	Sessions           []reportCohortMember `json:"sessions"`
	Cases              []reportCohortMember `json:"cases"`
}

type reportCohortMember struct {
	SessionID   string `json:"sessionId,omitempty"`
	CaseID      string `json:"caseId,omitempty"`
	Eligibility string `json:"eligibility"`
	ReasonRef   string `json:"reasonRef"`
}

func (in *reportCohortInput) valid() bool {
	const dateFormat = "2006-01-02"
	start, startErr := time.Parse(dateFormat, in.WindowStart)
	end, endErr := time.Parse(dateFormat, in.WindowEndExclusive)
	in.CohortKey = strings.TrimSpace(in.CohortKey)
	in.AnalysisCutoff = in.AnalysisCutoff.UTC().Truncate(time.Microsecond)
	return reportCohortKey.MatchString(in.CohortKey) && outcomeReference(&in.DefinitionRef, true) &&
		startErr == nil && endErr == nil && start.Year() >= 1 && end.After(start) &&
		!in.AnalysisCutoff.IsZero() && normalizeCohortMembers(in.Sessions, true) && normalizeCohortMembers(in.Cases, false)
}

func normalizeCohortMembers(members []reportCohortMember, sessions bool) bool {
	if len(members) == 0 || len(members) > 100 {
		return false
	}
	seen := make(map[string]bool, len(members))
	for i := range members {
		m := &members[i]
		id, unused := &m.CaseID, m.SessionID
		if sessions {
			id, unused = &m.SessionID, m.CaseID
		}
		switch m.Eligibility {
		case "included", "excluded", "missing_evidence":
		default:
			return false
		}
		if unused != "" || !core.NormalizeID(id, true) || seen[*id] || !outcomeReference(&m.ReasonRef, true) {
			return false
		}
		seen[*id] = true
	}
	// Membership is a set. Reordering the selected rows keeps the command intent.
	sort.Slice(members, func(i, j int) bool {
		if sessions {
			return members[i].SessionID < members[j].SessionID
		}
		return members[i].CaseID < members[j].CaseID
	})
	return true
}

func DefineReportCohort(r *http.Request, tx *sql.Tx, a core.Actor) (core.Reply, error) {
	if err := core.RequireFacilityCommand(r, tx, a, ManageReportCohortOperation); err != nil {
		return core.Reply{}, err
	}
	var input reportCohortInput
	if err := core.ReadCommandBody(r, &input); err != nil {
		return core.Reply{}, err
	}
	if !input.valid() {
		return core.Reply{}, core.Problem(http.StatusUnprocessableEntity, "invalid_reporting_cohort")
	}
	for _, member := range input.Cases {
		if err := core.HoldCaseAccess(r.Context(), tx, a, "view_case", member.CaseID); err != nil {
			return core.Reply{}, err
		}
	}
	return core.RunCommand(r, tx, a, ManageReportCohortOperation, "reporting_cohort", input, func() (core.CommandResult, error) {
		return saveReportCohort(r, tx, a, input)
	})
}

func saveReportCohort(r *http.Request, tx *sql.Tx, a core.Actor, in reportCohortInput) (core.CommandResult, error) {
	var result core.CommandResult
	sessions, err := json.Marshal(in.Sessions)
	if err != nil {
		return result, err
	}
	cases, err := json.Marshal(in.Cases)
	if err != nil {
		return result, err
	}
	var id string
	err = tx.QueryRowContext(r.Context(), saveReportCohortSQL, a.FacilityID, in.CohortKey, in.DefinitionRef,
		in.WindowStart, in.WindowEndExclusive, in.AnalysisCutoff, a.StaffID, sessions, cases).Scan(&id)
	if errors.Is(err, sql.ErrNoRows) {
		return result, core.Problem(http.StatusUnprocessableEntity, "report_cohort_scope_or_dates")
	}
	if err != nil {
		return result, outcomeConstraint(err)
	}
	return core.CommandResult{Target: id, Body: map[string]any{
		"cohortId": id, "cohortKey": in.CohortKey, "definitionRef": in.DefinitionRef,
		"windowStart": in.WindowStart, "windowEndExclusive": in.WindowEndExclusive, "analysisCutoff": in.AnalysisCutoff,
	}}, nil
}

func ListReportCohorts(r *http.Request, tx *sql.Tx, a core.Actor) (core.Reply, error) {
	if err := core.RequireFacilityCommand(r, tx, a, ManageReportCohortOperation); err != nil {
		return core.Reply{}, err
	}
	query := r.URL.Query()
	after := query.Get("after")
	if query.Has("after") && (len(query["after"]) != 1 || !core.NormalizeID(&after, true)) {
		return core.Reply{}, core.Problem(http.StatusBadRequest, "invalid_report_cohort_cursor")
	}
	var page json.RawMessage
	if err := tx.QueryRowContext(r.Context(), listReportCohortsSQL, a.FacilityID, after, readableSessionReportMethods).Scan(&page); err != nil {
		return core.Reply{}, err
	}
	if err := core.AuditAccess(r, tx, a, "reporting_cohort", "allowed"); err != nil {
		return core.Reply{}, err
	}
	return core.Reply{Body: page}, nil
}

const saveReportCohortSQL = `
	WITH sessions AS (
		SELECT s.id,s.slot,m.eligibility,m."reasonRef" AS reason_ref
		FROM jsonb_to_recordset($8::jsonb) AS m("sessionId" uuid,eligibility text,"reasonRef" text)
		JOIN theatre_session s ON (s.facility_id,s.id)=($1,m."sessionId")
		JOIN facility f ON f.id=s.facility_id
		WHERE daterange($4::text::date,$5::text::date) @> (lower(s.slot) AT TIME ZONE f.timezone)::date
		  AND upper(s.slot)<=$6
	), cases AS (
		SELECT c.id,CASE WHEN m.eligibility<>'missing_evidence' THEN c.waiting_since END AS entry_at,
		       m.eligibility,m."reasonRef" AS reason_ref
		FROM jsonb_to_recordset($9::jsonb) AS m("caseId" uuid,eligibility text,"reasonRef" text)
		JOIN operative_case c ON (c.facility_id,c.id)=($1,m."caseId")
	), cohort AS (
		INSERT INTO reporting_cohort (facility_id,cohort_key,definition_ref,inclusion_window,analysis_cutoff_at,defined_by_staff_id)
		SELECT $1,$2,$3,daterange($4::text::date,$5::text::date),$6,$7
		WHERE $6>clock_timestamp() AND (SELECT count(*) FROM sessions)=jsonb_array_length($8)
		  AND (SELECT count(*) FROM cases)=jsonb_array_length($9)
		RETURNING facility_id,id,defined_at
	), frozen_sessions AS (
		INSERT INTO reporting_cohort_session (facility_id,cohort_id,session_id,staffed_slot,eligibility,reason_ref,captured_at)
		SELECT c.facility_id,c.id,s.id,s.slot,s.eligibility,s.reason_ref,c.defined_at FROM cohort c CROSS JOIN sessions s
	), frozen_cases AS (
		INSERT INTO reporting_cohort_case (facility_id,cohort_id,case_id,entry_at,eligibility,reason_ref,captured_at)
		SELECT c.facility_id,c.id,p.id,p.entry_at,p.eligibility,p.reason_ref,c.defined_at FROM cohort c CROSS JOIN cases p
	)
	SELECT id FROM cohort
`

const listReportCohortsSQL = `
	WITH page AS (
		SELECT c.id,c.cohort_key,c.definition_ref,c.inclusion_window,c.analysis_cutoff_at,c.defined_at,
		       r.id AS run_id,r.revision,r.source_as_of
		FROM reporting_cohort c
		LEFT JOIN reporting_cohort cursor ON (cursor.facility_id,cursor.id)=(c.facility_id,nullif($2,'')::uuid)
		LEFT JOIN LATERAL (
			SELECT id,revision,source_as_of FROM report_run
			WHERE (facility_id,cohort_id)=(c.facility_id,c.id) AND (` + reportMethodNameSQL + `)=ANY($3::text[])
			ORDER BY revision DESC LIMIT 1
		) r ON true
		WHERE c.facility_id=$1 AND ($2='' OR (c.defined_at,c.id)<(cursor.defined_at,cursor.id))
		ORDER BY c.defined_at DESC,c.id DESC LIMIT 51
	), rows AS (
		SELECT *,row_number() OVER (ORDER BY defined_at DESC,id DESC) AS row_number FROM page
	)
	SELECT jsonb_build_object(
		'cohorts',coalesce(jsonb_agg(jsonb_build_object(
			'cohortId',id,'cohortKey',cohort_key,'definitionRef',definition_ref,
			'windowStart',lower(inclusion_window),'windowEndExclusive',upper(inclusion_window),
			'analysisCutoff',analysis_cutoff_at,'definedAt',defined_at,
			'latestRunId',run_id,'latestRevision',revision,'latestSourceAsOf',source_as_of
		) ORDER BY row_number) FILTER (WHERE row_number<=50),'[]'::jsonb),
		'nextAfter',CASE WHEN count(*)>50 THEN (array_agg(id ORDER BY row_number))[50] END
	) FROM rows
`

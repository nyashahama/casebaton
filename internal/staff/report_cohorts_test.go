package staff

import (
	"encoding/json"
	"strings"
	"testing"
	"time"
)

func TestOpeningReportCohortsValidateAndFreezeExplicitMembership(t *testing.T) {
	admin, runtime := fundingTestDatabase(t)
	seedOutcomeCases(t, admin)
	fundingTestExec(t, admin, `
		INSERT INTO staff_grant (facility_id,staff_id,capability,role_code,scope_kind,granted_by,valid_from)
		SELECT id(1),id(who),'manage_report_cohort','test_report','facility',id(13),now()
		FROM (VALUES (10),(11)) grants(who);
	`)
	clerk := openingTestCall(t, runtime, "clerk")
	liaison := openingTestCall(t, runtime, "liaison")
	booker := openingTestCall(t, runtime, "booker")
	path := "/reports/cohorts"
	var day time.Time
	err := admin.QueryRowContext(t.Context(), `SELECT (lower(slot) AT TIME ZONE 'Africa/Johannesburg')::date
		FROM casebaton.theatre_session WHERE id=fixture.id(50)`).Scan(&day)
	if err != nil {
		t.Fatal(err)
	}
	input := map[string]any{
		"cohortKey": "approved-sample", "definitionRef": "baseline/site-approval",
		"windowStart": day.Format("2006-01-02"), "windowEndExclusive": day.AddDate(0, 0, 1).Format("2006-01-02"),
		"analysisCutoff": day.AddDate(0, 0, 1).Format(time.RFC3339),
		"sessions":       []map[string]any{{"sessionId": fundingTestID(50), "eligibility": "included", "reasonRef": "staffed-roster"}},
		"cases": []map[string]any{
			{"caseId": fundingTestID(41), "eligibility": "included", "reasonRef": "eligible-waitlist"},
			{"caseId": fundingTestID(40), "eligibility": "missing_evidence", "reasonRef": "verify-waitlist"},
		},
	}
	body := func() string {
		raw, err := json.Marshal(input)
		if err != nil {
			t.Fatal(err)
		}
		return string(raw)
	}
	booker("GET", path, "", "", "", 403)
	booker("POST", path, body(), "", "no-cohort-grant", 403)
	liaison("POST", path, body(), "", "no-case-access", 404)

	sessions := input["sessions"].([]map[string]any)
	input["sessions"] = append(sessions, sessions[0])
	clerk("POST", path, body(), "", "duplicate-member", 422)
	input["sessions"] = []map[string]any{{"sessionId": fundingTestID(9001), "eligibility": "included", "reasonRef": "other-site"}}
	clerk("POST", path, body(), "", "invalid-session", 422)
	input["sessions"] = sessions

	empty := clerk("GET", path, "", "", "", 200)
	if len(empty["cohorts"].([]any)) != 0 {
		t.Fatalf("failed definitions must roll back: %v", empty)
	}
	saved := clerk("POST", path, body(), "", "new-cohort", 201)
	cases := input["cases"].([]map[string]any)
	input["cases"] = []map[string]any{cases[1], cases[0]}
	replay := clerk("POST", path, body(), "", "new-cohort", 201)
	if saved["commandId"] == nil || saved["commandId"] != replay["commandId"] || saved["cohortId"] != replay["cohortId"] {
		t.Fatalf("set membership replay: %v %v", saved, replay)
	}
	clerk("POST", path, body(), "", "duplicate-key", 409)
	input["definitionRef"] = "replacement/definition"
	clerk("POST", path, body(), "", "new-cohort", 409)
	receipt := staffTestRequest(t, runtime, "clerk")("GET", "/command-receipt", "", "", "new-cohort", "manage_report_cohort")
	if receipt.Code != 200 {
		t.Fatalf("definition receipt: %d %s", receipt.Code, receipt.Body)
	}
	list := staffTestRequest(t, runtime, "clerk")("GET", path, "", "", "", "")
	if list.Code != 200 || !strings.Contains(list.Body.String(), "baseline/site-approval") ||
		strings.Contains(list.Body.String(), fundingTestID(40)) || strings.Contains(list.Body.String(), fundingTestID(50)) {
		t.Fatalf("cohort index metadata: %d %s", list.Code, list.Body)
	}
	clerk("GET", path+"?after=approved-sample&after=other", "", "", "", 400)
	if page := clerk("GET", path+"?after="+saved["cohortId"].(string), "", "", "", 200); len(page["cohorts"].([]any)) != 0 {
		t.Fatalf("cursor must advance past the last returned cohort: %v", page)
	}

	var members, sessionsCount, missingDates int
	err = admin.QueryRowContext(t.Context(), `SELECT
		(SELECT count(*) FROM casebaton.reporting_cohort_case WHERE cohort_id=$1),
		(SELECT count(*) FROM casebaton.reporting_cohort_session WHERE cohort_id=$1),
		(SELECT count(*) FROM casebaton.reporting_cohort_case WHERE cohort_id=$1 AND entry_at IS NULL)
	`, saved["cohortId"]).Scan(&members, &sessionsCount, &missingDates)
	if err != nil || members != 2 || sessionsCount != 1 || missingDates != 1 {
		t.Fatalf("frozen members: %d cases, %d sessions, %d missing dates: %v", members, sessionsCount, missingDates, err)
	}
	fundingTestExec(t, admin, `UPDATE staff_grant SET revoked_at=clock_timestamp(),revoked_by=id(13)
		WHERE staff_id=id(10) AND capability='manage_report_cohort';`)
	clerk("GET", path, "", "", "", 403)
	receipt = staffTestRequest(t, runtime, "clerk")("GET", "/command-receipt", "", "", "new-cohort", "manage_report_cohort")
	if receipt.Code != 403 {
		t.Fatalf("revoked cohort receipt: %d %s", receipt.Code, receipt.Body)
	}
}

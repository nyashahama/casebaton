package staff

import (
	"database/sql"
	"fmt"
	"reflect"
	"strings"
	"testing"
	"time"

	"github.com/nyashahama/casebaton/internal/staff/core"
	"github.com/nyashahama/casebaton/internal/staff/outcomes"
)

func seedSessionReport(t *testing.T, admin *sql.DB) {
	t.Helper()
	fundingTestExec(t, admin, `
		INSERT INTO site_policy (facility_id,id,revision,effective_from,approved_by,rules)
		SELECT facility_id,id(27),(SELECT max(p.revision)+1 FROM site_policy p WHERE p.facility_id=site_policy.facility_id),now(),approved_by,rules ||
		    '{"reportingMinimumCellSize":2,"reportingSettlementLagDays":0,"reportingCurrency":"ZAR"}'::jsonb
		FROM site_policy WHERE id=id(20);
		UPDATE site_control SET policy_id=id(27) WHERE facility_id=id(1);
		INSERT INTO staff_grant (facility_id,staff_id,capability,role_code,scope_kind,granted_by,valid_from)
		VALUES (id(1),id(10),'view_session_report','test_report','facility',id(13),now()),
		       (id(1),id(10),'prepare_session_report','test_report','facility',id(13),now());
		INSERT INTO theatre_session (facility_id,id,source_id,session_ref,room_id,surgeon_id,slot)
		VALUES (id(1),id(54),id(22),'past-2',id(110),id(112),tstzrange(now()-interval '3 days 1 hour',now()-interval '3 days','[)'));
		INSERT INTO reporting_cohort (facility_id,id,cohort_key,definition_ref,inclusion_window,analysis_cutoff_at,defined_by_staff_id,defined_at)
		VALUES (id(1),id(880),'baseline','document/comparable-sessions',daterange(current_date-4,current_date),
		        now()-interval '1 day',id(13),now()-interval '10 days');
		INSERT INTO reporting_cohort_session (facility_id,cohort_id,session_id,staffed_slot,eligibility,reason_ref,captured_at)
		SELECT facility_id,id(880),id,slot,'included','signed-roster',now()-interval '4 days'
		FROM theatre_session WHERE id IN (id(53),id(54));
		INSERT INTO reporting_cohort_case (facility_id,cohort_id,case_id,entry_at,eligibility,reason_ref,captured_at)
		SELECT facility_id,id(880),id,waiting_since,'included','baseline-queue',now()-interval '4 days'
		FROM operative_case WHERE id IN (id(40),id(41));
		INSERT INTO outcome_discrepancy (facility_id,source_observation_id,record_kind,source_ref,reason,owner_id)
		VALUES (id(1),id(84),'register','private-register-reference','case_link_missing',id(13));
	`)
}

func reportTestCutoff(t *testing.T, admin *sql.DB) time.Time {
	t.Helper()
	var cutoff time.Time
	if err := admin.QueryRowContext(t.Context(), "SELECT clock_timestamp()").Scan(&cutoff); err != nil {
		t.Fatal(err)
	}
	return cutoff
}

func postSessionReportBody(cutoff time.Time, previous any) string {
	if previous == nil {
		return fmt.Sprintf(`{"cohortId":%q,"sourceAsOf":%q}`, fundingTestID(880), cutoff.Format(time.RFC3339Nano))
	}
	return fmt.Sprintf(`{"cohortId":%q,"sourceAsOf":%q,"previousRunId":%q}`, fundingTestID(880), cutoff.Format(time.RFC3339Nano), previous)
}

func reportMetric(t *testing.T, report map[string]any, key string) map[string]any {
	t.Helper()
	metrics, ok := report["measures"].([]any)
	if !ok {
		t.Fatalf("report measures unavailable: %v", report)
	}
	for _, item := range metrics {
		row := item.(map[string]any)
		if row["metric"] == key {
			return row
		}
	}
	t.Fatalf("metric %q missing: %v", key, report)
	return nil
}

func TestOpeningSessionReportContinuesHistoricalMethod(t *testing.T) {
	admin, runtime := fundingTestDatabase(t)
	seedOutcomeCases(t, admin)
	seedSessionReport(t, admin)
	fundingTestExec(t, admin, `
		INSERT INTO staff_grant (facility_id,staff_id,capability,role_code,scope_kind,granted_by,valid_from)
		VALUES (id(1),id(10),'manage_report_cohort','test_report','facility',id(13),now())
	`)
	// Persist the v1 method reference and cohort fingerprint found in existing databases.
	facility, cohort := fundingTestID(1), fundingTestID(880)
	tx, err := core.BeginFacility(t.Context(), runtime, facility)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback()
	var oldID string
	err = tx.QueryRowContext(t.Context(), outcomes.SaveSessionReportSQL, facility, cohort, reportTestCutoff(t, admin),
		1, "session-report/v1", fundingTestID(27), fundingTestID(10), "ZAR", 0, "").Scan(&oldID)
	if err != nil {
		t.Fatal(err)
	}
	if err := tx.Commit(); err != nil {
		t.Fatal(err)
	}

	clerk := openingTestCall(t, runtime, "clerk")
	query := "/reports/sessions?cohortId=" + cohort
	frozen := clerk("GET", query+"&revision=1", "", "", "", 200)
	index := clerk("GET", "/reports/cohorts", "", "", "", 200)
	if frozen["method"] != "session-report/v1" || index["cohorts"].([]any)[0].(map[string]any)["latestRunId"] != oldID {
		t.Fatalf("previous report no longer discoverable with its method: %v %v", frozen, index)
	}
	clerk("POST", "/reports/sessions", postSessionReportBody(reportTestCutoff(t, admin), oldID), "", "after-upgrade", 201)
	current := clerk("GET", query, "", "", "", 200)
	if current["revision"] != float64(2) || current["method"] != "session-report/v3" {
		t.Fatalf("new calculation did not identify its method: %v", current["method"])
	}
	if historic := clerk("GET", query+"&revision=1", "", "", "", 200); !reflect.DeepEqual(frozen, historic) {
		t.Fatal("preparing the next revision changed the saved v1 report")
	}
}

func TestOpeningSessionReportsFreezeCoverageAndSuppressSmallCells(t *testing.T) {
	admin, runtime := fundingTestDatabase(t)
	happened := seedOutcomeCases(t, admin)
	seedSessionReport(t, admin)
	clerk := openingTestCall(t, runtime, "clerk")
	casePath := "/cases/" + fundingTestID(40) + "/outcomes"
	reportPath := "/reports/sessions"
	caseVersion := outcomeCaseVersion(t, runtime, "clerk", fundingTestID(40))
	first := clerk("POST", casePath, registerTestBody(180, happened, "completed"), caseVersion, "op", 201)
	secondOp := strings.Replace(registerTestBody(182, happened, "completed"), "register-1", "register-2", 1)
	clerk("POST", "/cases/"+fundingTestID(41)+"/outcomes", secondOp, outcomeCaseVersion(t, runtime, "clerk", fundingTestID(41)), "op-2", 201)
	cutoff := reportTestCutoff(t, admin)
	body := postSessionReportBody(cutoff, nil)
	openingTestCall(t, runtime, "liaison")("POST", reportPath, body, "", "denied", 403)
	run := clerk("POST", reportPath, body, "", "first-run", 201)
	retry := clerk("POST", reportPath, body, "", "first-run", 201)
	if run["runId"] == nil || retry["runId"] != run["runId"] || retry["commandId"] != run["commandId"] {
		t.Fatalf("report receipt recovery: %v %v", run, retry)
	}
	query := reportPath + "?cohortId=" + fundingTestID(880)
	current := clerk("GET", query, "", "", "", 200)
	measure := reportMetric(t, current, "completed_operations_per_staffed_session")
	if measure["numerator"] != "2" || measure["denominator"] != "2" || current["definitionRef"] != "document/comparable-sessions" ||
		current["sourceAsOf"] == nil || current["revision"] != float64(1) {
		t.Fatalf("cohort and staffed denominator: %v", current)
	}
	discrepancy := reportMetric(t, current, "unresolved_register_links")
	if discrepancy["numerator"] != "2" {
		t.Fatalf("open discrepancy and unused correction witness: %v", discrepancy)
	}
	correction := outcomeRegisterCorrection(t, registerTestBody(181, happened, "voided"), first["registerRevisionId"])
	clerk("POST", casePath, correction, outcomeCaseVersion(t, runtime, "clerk", fundingTestID(40)), "void", 201)
	secondCutoff := reportTestCutoff(t, admin)
	clerk("POST", reportPath, postSessionReportBody(secondCutoff, nil), "", "stale-run", 412)
	updated := clerk("POST", reportPath, postSessionReportBody(secondCutoff, run["runId"]), "", "updated-run", 201)
	if updated["revision"] != float64(2) {
		t.Fatalf("late correction must create a new report: %v", updated)
	}
	live := clerk("GET", query, "", "", "", 200)
	if reportMetric(t, live, "completed_operations_per_staffed_session")["suppressed"] != true {
		t.Fatalf("one completion is protected: %v", live)
	}
	if row := reportMetric(t, live, "unresolved_register_links"); row["suppressed"] != true || row["numerator"] != nil {
		t.Fatalf("the remaining unresolved record must be protected: %v", row)
	}
	historic := clerk("GET", query+"&revision=1", "", "", "", 200)
	if measure := reportMetric(t, historic, "completed_operations_per_staffed_session"); measure["numerator"] != "2" {
		t.Fatalf("prior cutoff must reproduce the historical result: %v", historic)
	}
	openingTestCall(t, runtime, "liaison")("GET", query, "", "", "", 403)
}

func TestOpeningSessionReportAppliesFinanceReversalAndStricterCurrentPrivacy(t *testing.T) {
	admin, runtime := fundingTestDatabase(t)
	happened := seedOutcomeCases(t, admin)
	seedSessionReport(t, admin)
	fundingTestExec(t, admin, `
		INSERT INTO staff_grant (facility_id,staff_id,capability,role_code,scope_kind,granted_by,valid_from)
		VALUES (id(1),id(10),'record_finance_posting','test_report','facility',id(13),now());
	`)
	clerk := openingTestCall(t, runtime, "clerk")
	procedure := registerTestBody(180, happened, "completed")
	date := happened.UTC().Format("2006-01-02")
	record := func(caseNumber int, body, key string) map[string]any {
		t.Helper()
		caseID := fundingTestID(caseNumber)
		return clerk("POST", "/cases/"+caseID+"/outcomes", body, outcomeCaseVersion(t, runtime, "clerk", caseID), key, 201)
	}
	record(40, procedure, "op-1")
	record(41, strings.Replace(procedure, "register-1", "register-2", 1), "op-2")
	firstReceipt := record(40, financeTestBody(184, "receipt-1", "collection", 16000, date, nil), "receipt-1")
	record(41, financeTestBody(184, "receipt-2", "collection", 12000, date, nil), "receipt-2")
	record(40, financeTestBody(184, "cost-1", "lens", 2000, date, nil), "cost-1")
	record(41, financeTestBody(184, "cost-2", "lens", 2000, date, nil), "cost-2")

	reportPath := "/reports/sessions"
	query := reportPath + "?cohortId=" + fundingTestID(880)
	initialRequest := postSessionReportBody(reportTestCutoff(t, admin), nil)
	first := clerk("POST", reportPath, initialRequest, "", "report-1", 201)
	original := clerk("GET", query, "", "", "", 200)
	if measure := reportMetric(t, original, "settled_facility_collections"); measure["numerator"] != "28000" || measure["unit"] != "ZAR minor" {
		t.Fatalf("settled collections: %v", measure)
	}
	if measure := reportMetric(t, original, "completed_patient_wait_days"); measure["denominator"] != "2" || measure["numerator"] == "0" || measure["numerator"] == nil {
		t.Fatalf("wait time from recorded entry: %v", measure)
	}

	record(40, financeTestBody(185, "refund", "reversal", -11000, date, firstReceipt["postingId"]), "refund")
	clerk("POST", reportPath, postSessionReportBody(reportTestCutoff(t, admin), first["runId"]), "", "report-2", 201)
	current := clerk("GET", query, "", "", "", 200)
	if measure := reportMetric(t, current, "settled_facility_collections"); measure["numerator"] != "17000" {
		t.Fatalf("net collections after the signed reversal: %v", measure)
	}
	if measure := reportMetric(t, current, "posted_facility_costs"); measure["numerator"] != "4000" {
		t.Fatalf("a collection reversal cannot reduce lens costs: %v", measure)
	}
	fundingTestExec(t, admin, `
		INSERT INTO site_policy (facility_id,id,revision,effective_from,approved_by,rules)
		SELECT facility_id,id(28),3,now(),approved_by,rules || '{"reportingMinimumCellSize":3}'::jsonb
		FROM site_policy WHERE id=id(27);
		UPDATE site_control SET policy_id=id(28) WHERE facility_id=id(1);
	`)
	historic := clerk("GET", query+"&revision=1", "", "", "", 200)
	if measure := reportMetric(t, historic, "settled_facility_collections"); measure["suppressed"] != true || measure["numerator"] != nil ||
		historic["policyId"] != fundingTestID(27) {
		t.Fatalf("old runs must honor stricter current disclosure without losing provenance: %v", historic)
	}
	receipt := staffTestRequest(t, runtime, "clerk")("GET", "/command-receipt", "", "", "report-1", "prepare_session_report")
	if receipt.Code != 200 || strings.Contains(receipt.Body.String(), "28000") {
		t.Fatalf("receipt reports acceptance and no protected measure: %d %s", receipt.Code, receipt.Body)
	}
}

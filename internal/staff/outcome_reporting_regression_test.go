package staff

import (
	"fmt"
	"strings"
	"testing"
	"time"
)

func TestOpeningReportUsesVerifiedSettlementAsOfCutoff(t *testing.T) {
	admin, runtime := fundingTestDatabase(t)
	happened := seedOutcomeCases(t, admin)
	seedSessionReport(t, admin)
	fundingTestExec(t, admin, `
		INSERT INTO staff_grant (facility_id,staff_id,capability,role_code,scope_kind,granted_by,valid_from)
		VALUES (id(1),id(10),'record_finance_posting','test_report','facility',id(13),now());
	`)
	clerk := openingTestCall(t, runtime, "clerk")
	date := happened.UTC().Format(time.DateOnly)
	caseID := fundingTestID(40)
	path := "/cases/" + caseID + "/outcomes"
	post := func(id, body, key string) map[string]any {
		return clerk("POST", "/cases/"+id+"/outcomes", body, outcomeCaseVersion(t, runtime, "clerk", id), key, 201)
	}
	first := post(caseID, financeTestBody(184, "receipt-1", "collection", 16000, date, nil), "receipt")
	pending := post(fundingTestID(41), strings.Replace(financeTestBody(184, "receipt-2", "collection", 12000, date, nil),
		fmt.Sprintf(`,"settledOn":%q`, date), "", 1), "pending-collection")
	refund := post(caseID, strings.Replace(financeTestBody(185, "refund", "reversal", -11000, date, first["postingId"]),
		fmt.Sprintf(`,"settledOn":%q`, date), "", 1), "pending-refund")
	reportPath := "/reports/sessions"
	query := reportPath + "?cohortId=" + fundingTestID(880)
	report := clerk("POST", reportPath, postSessionReportBody(reportTestCutoff(t, admin), nil), "", "pending", 201)
	if row := reportMetric(t, clerk("GET", query, "", "", "", 200), "settled_facility_collections"); row["suppressed"] != true {
		t.Fatalf("pending postings should establish only one settled collection: %v", row)
	}
	beforeSettlement := reportTestCutoff(t, admin)
	body := func(posting any, proof int, settledOn string) string {
		return fmt.Sprintf(`{"kind":"finance_settlement","financeSettlement":{"postingId":%q,"sourceObservationId":%q,"settledOn":%q}}`,
			posting, fundingTestID(proof), settledOn)
	}
	version := outcomeCaseVersion(t, runtime, "clerk", caseID)
	clerk("POST", path, body(refund["postingId"], 183, date), `"1"`, "stale", 412)
	clerk("POST", path, body(refund["postingId"], 180, date), version, "wrong-witness", 422)
	clerk("POST", path, body(refund["postingId"], 183, happened.AddDate(0, 0, -1).UTC().Format(time.DateOnly)), version, "early", 422)
	denied := openingTestCall(t, runtime, "booker")
	denied("POST", path, body(refund["postingId"], 183, date), version, "wrong-grant", 403)
	refundBody := body(refund["postingId"], 183, date)
	recorded := clerk("POST", path, refundBody, version, "settled-refund", 201)
	retry := clerk("POST", path, refundBody, version, "settled-refund", 201)
	receipt := staffTestRequest(t, runtime, "clerk")("GET", "/command-receipt", "", "", "settled-refund", "record_finance_settlement")
	if recorded["settlementId"] == nil || retry["commandId"] != recorded["commandId"] || receipt.Code != 200 {
		t.Fatalf("settlement receipt and replay: %v %v %d %s", recorded, retry, receipt.Code, receipt.Body)
	}
	clerk("POST", path, refundBody, outcomeCaseVersion(t, runtime, "clerk", caseID), "duplicate-settlement", 409)
	post(fundingTestID(41), body(pending["postingId"], 183, date), "collection-settled")
	current := clerk("GET", path, "", "", "", 200)
	foundRefund := false
	for _, item := range current["finance"].([]any) {
		posting := item.(map[string]any)
		if posting["postingId"] == refund["postingId"] {
			foundRefund = posting["settledOn"] == date && posting["settlementId"] == recorded["settlementId"]
		}
	}
	if !foundRefund {
		t.Fatalf("finance detail did not show the verified settlement: %v", current)
	}
	report = clerk("POST", reportPath, postSessionReportBody(beforeSettlement, report["runId"]), "", "before-settlement", 201)
	if row := reportMetric(t, clerk("GET", query, "", "", "", 200), "settled_facility_collections"); row["suppressed"] != true {
		t.Fatalf("a backdated settlement must be excluded at an earlier cutoff: %v", row)
	}
	clerk("POST", reportPath, postSessionReportBody(reportTestCutoff(t, admin), report["runId"]), "", "settled", 201)
	if row := reportMetric(t, clerk("GET", query, "", "", "", 200), "settled_facility_collections"); row["numerator"] != "17000" {
		t.Fatalf("settlement should net the reversal once: %v", row)
	}
	historical := clerk("GET", query+"&revision=1", "", "", "", 200)
	if row := reportMetric(t, historical, "settled_facility_collections"); row["suppressed"] != true {
		t.Fatalf("settlement leaked into an earlier report: %v", row)
	}
}

func TestOpeningReportCountsWitnessedRowsUntilTheyAreLinked(t *testing.T) {
	admin, runtime := fundingTestDatabase(t)
	fundingTestExec(t, admin, `
		INSERT INTO theatre_session (facility_id,id,source_id,session_ref,room_id,surgeon_id,slot)
		VALUES (id(1),id(53),id(22),'past-1',id(110),id(112),tstzrange(now()-interval '2 days 1 hour',now()-interval '2 days','[)'));
	`)
	seedSessionReport(t, admin)
	fundingTestExec(t, admin, `
		INSERT INTO staff_grant (facility_id,staff_id,capability,role_code,scope_kind,source_id,granted_by,valid_from)
		VALUES (id(1),id(10),'record_outcome_observation','test_report','source',id(22),id(13),now());
		INSERT INTO staff_grant (facility_id,staff_id,capability,role_code,scope_kind,granted_by,valid_from)
		VALUES (id(1),id(10),'record_register_outcome','test_report','facility',id(13),now());
	`)
	clerk := openingTestCall(t, runtime, "clerk")
	witnessRoute := "/sources/" + fundingTestID(22) + "/outcome-observations"
	witness := func(reference, key string) string {
		body := fmt.Sprintf(`{"kind":"register","reference":%q,"observedAt":%q}`, reference, reportTestCutoff(t, admin).Format(time.RFC3339Nano))
		return clerk("POST", witnessRoute, body, "", key, 201)["sourceObservationId"].(string)
	}
	_ = witness("hospital/register/row-1", "witness-1")
	row1 := witness("hospital/register/row-1", "witness-1-again")
	row2 := witness("hospital/register/row-2", "witness-2")
	fundingTestExec(t, admin, fmt.Sprintf(`
		INSERT INTO outcome_discrepancy (facility_id,source_observation_id,record_kind,source_ref,reason,owner_id)
		VALUES (id(1),'%s','register','hospital/register/row-1','case_link_missing',id(13));
	`, row1))
	reportPath := "/reports/sessions"
	query := reportPath + "?cohortId=" + fundingTestID(880)
	run := clerk("POST", reportPath, postSessionReportBody(reportTestCutoff(t, admin), nil), "", "unlinked", 201)
	assertUnlinked := func(query, want string) {
		t.Helper()
		row := reportMetric(t, clerk("GET", query, "", "", "", 200), "unresolved_register_links")
		if row["numerator"] != want {
			t.Fatalf("unresolved register rows as of cutoff: %v, want %s", row, want)
		}
	}
	assertUnlinked(query, "3")
	var happened time.Time
	if err := admin.QueryRowContext(t.Context(), `SELECT lower(slot) FROM casebaton.theatre_session WHERE id=fixture.id(53)`).Scan(&happened); err != nil {
		t.Fatal(err)
	}
	link := func(witnessID, ref, caseID string) {
		body := fmt.Sprintf(`{"kind":"register","register":{"sourceObservationId":%q,"operationRef":%q,
			"sessionId":%q,"procedureCode":"CATARACT","side":"left","disposition":"completed","happenedAt":%q}}`,
			witnessID, ref, fundingTestID(53), happened.Format(time.RFC3339Nano))
		clerk("POST", "/cases/"+caseID+"/outcomes", body, outcomeCaseVersion(t, runtime, "clerk", caseID), ref, 201)
	}
	link(row1, "first", fundingTestID(40))
	run = clerk("POST", reportPath, postSessionReportBody(reportTestCutoff(t, admin), run["runId"]), "", "first-linked", 201)
	assertUnlinked(query, "2")
	link(row2, "second", fundingTestID(41))
	clerk("POST", reportPath, postSessionReportBody(reportTestCutoff(t, admin), run["runId"]), "", "second-linked", 201)
	if row := reportMetric(t, clerk("GET", query, "", "", "", 200), "unresolved_register_links"); row["suppressed"] != true {
		t.Fatalf("only one unrelated discrepancy should remain and be protected: %v", row)
	}
	assertUnlinked(query+"&revision=1", "3")
}

func TestOpeningReportResolvesSlotWithCompletionOutsideCaseCohort(t *testing.T) {
	admin, runtime := fundingTestDatabase(t)
	seedOutcomeCases(t, admin)
	movePath := strings.TrimSuffix(submittedMoveForReadback(t, admin, runtime), "/reconciliations")
	seedSessionReport(t, admin)
	fundingTestExec(t, admin, `
		-- Move the synthetic origin session and endpoint into the analysis period
		-- after setup has exercised the real pre-operation workflow.
		UPDATE theatre_session SET slot=tstzrange(now()-interval '3 hours',now()-interval '1 hour','[)') WHERE id=id(51);
		ALTER TABLE booking_endpoint DISABLE TRIGGER keep_history;
		UPDATE booking_endpoint e SET slot=tstzrange(now()-interval '3 hours',now()-interval '2 hours','[)')
		FROM offer o JOIN booking_move m ON m.offer_id=o.id WHERE e.id=o.origin_endpoint_id;
		ALTER TABLE booking_endpoint ENABLE TRIGGER keep_history;
		ALTER TABLE booking_move DISABLE TRIGGER booking_move_transition;
		UPDATE booking_move SET submitted_at=now()-interval '4 hours';
		ALTER TABLE booking_move ENABLE TRIGGER booking_move_transition;
		INSERT INTO reporting_cohort (facility_id,id,cohort_key,definition_ref,inclusion_window,analysis_cutoff_at,defined_by_staff_id,defined_at)
		VALUES (id(1),id(881),'slot-baseline','document/slot-analysis',daterange(current_date-2,current_date+1),
		        now()-interval '30 minutes',id(13),now()-interval '1 day');
		INSERT INTO reporting_cohort_session (facility_id,cohort_id,session_id,staffed_slot,eligibility,reason_ref,captured_at)
		SELECT facility_id,id(881),id,slot,'included','signed-roster',now()-interval '1 day' FROM theatre_session WHERE id=id(51);
		INSERT INTO reporting_cohort_case (facility_id,cohort_id,case_id,entry_at,eligibility,reason_ref,captured_at)
		SELECT facility_id,id(881),id,waiting_since,'included','baseline-queue',now()-interval '1 day' FROM operative_case WHERE id=id(41);
	`)
	clerk := openingTestCall(t, runtime, "clerk")
	happened := reportTestCutoff(t, admin).Add(-150 * time.Minute)
	body := strings.Replace(registerTestBody(180, happened, "completed"), fundingTestID(53), fundingTestID(51), 1)
	completion := clerk("POST", "/cases/"+fundingTestID(40)+"/outcomes", body,
		outcomeCaseVersion(t, runtime, "clerk", fundingTestID(40)), "outside-cohort-operation", 201)
	slot := fmt.Sprintf(`{"endpointKind":"origin","sourceObservationId":%q,"disposition":"completed","registerRevisionId":%q}`,
		fundingTestID(186), completion["registerRevisionId"])
	openingTestCall(t, runtime, "booker")("POST", movePath+"/slot-dispositions", slot, `"2"`, "slot-completed", 201)
	reportBody := strings.Replace(postSessionReportBody(reportTestCutoff(t, admin), nil), fundingTestID(880), fundingTestID(881), 1)
	run := clerk("POST", "/reports/sessions", reportBody, "", "slot-report", 201)
	// The one-case measures are protected in the public report. Verify the saved counts.
	var unresolved, endpoints, operations int
	if err := admin.QueryRowContext(t.Context(), `
		SELECT max(numerator) FILTER (WHERE metric_key='unresolved_move_slot_dispositions'),
		       max(denominator) FILTER (WHERE metric_key='unresolved_move_slot_dispositions'),
		       max(numerator) FILTER (WHERE metric_key='completed_operations_per_staffed_session')
		FROM casebaton.report_measure WHERE run_id=$1 AND stratum_key='all'
	`, run["runId"]).Scan(&unresolved, &endpoints, &operations); err != nil {
		t.Fatal(err)
	}
	if unresolved != 0 || endpoints != 1 || operations != 0 {
		t.Fatalf("resolved physical slot with outside-cohort operation, got %d unresolved of %d and %d cohort operations", unresolved, endpoints, operations)
	}
}

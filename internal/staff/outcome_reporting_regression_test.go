package staff

import (
	"database/sql"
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
	reconciliation := submittedMoveForReadback(t, admin, runtime)
	publishMoveDestination(t, admin, 50)
	booker := openingTestCall(t, runtime, "booker")
	booker("POST", reconciliation, readbackBody(t, admin, "confirmed", "released", "booked", 862, 863), `"2"`, "confirmed", 201)
	movePath := strings.TrimSuffix(reconciliation, "/reconciliations")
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
		ALTER TABLE move_reconciliation DISABLE TRIGGER keep_history;
		UPDATE move_reconciliation SET verified_at=now()-interval '3 hours 30 minutes';
		ALTER TABLE move_reconciliation ENABLE TRIGGER keep_history;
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
	booker("POST", movePath+"/slot-dispositions", slot, `"3"`, "slot-completed", 201)
	reportBody := strings.Replace(postSessionReportBody(reportTestCutoff(t, admin), nil), fundingTestID(880), fundingTestID(881), 1)
	run := clerk("POST", "/reports/sessions", reportBody, "", "slot-report", 201)
	// The one-case measures are protected in the public report. Verify the saved counts.
	assertCompletion := func(runID any, wantUnresolved, wantOperations int) {
		t.Helper()
		var unresolved, endpoints, operations, completedChains int
		if err := admin.QueryRowContext(t.Context(), `
			SELECT max(numerator) FILTER (WHERE metric_key='unresolved_move_slot_dispositions'),
			       max(denominator) FILTER (WHERE metric_key='unresolved_move_slot_dispositions'),
			       max(numerator) FILTER (WHERE metric_key='completed_operations_per_staffed_session'),
			       max(numerator) FILTER (WHERE metric_key='completed_vacated_slot_chains')
			FROM casebaton.report_measure WHERE run_id=$1 AND stratum_key='all'
		`, runID).Scan(&unresolved, &endpoints, &operations, &completedChains); err != nil {
			t.Fatal(err)
		}
		if unresolved != wantUnresolved || endpoints != 1 || operations != wantOperations || completedChains != wantOperations {
			t.Fatalf("got %d unresolved of %d, %d staffed operations and %d completed chains, want %d unresolved and %d completions",
				unresolved, endpoints, operations, completedChains, wantUnresolved, wantOperations)
		}
	}
	assertCompletion(run["runId"], 0, 1)
	caseID := fundingTestID(40)
	endpoint := "/cases/" + caseID + "/outcomes"
	refresh := func(source int, disposition, key string, previous any) map[string]any {
		t.Helper()
		revised := strings.Replace(registerTestBody(source, happened, disposition), fundingTestID(53), fundingTestID(51), 1)
		return clerk("POST", endpoint, outcomeRegisterCorrection(t, revised, previous), outcomeCaseVersion(t, runtime, "clerk", caseID), key, 201)
	}
	prepare := func(key string, previous any) any {
		t.Helper()
		body := strings.Replace(postSessionReportBody(reportTestCutoff(t, admin), previous), fundingTestID(880), fundingTestID(881), 1)
		return clerk("POST", "/reports/sessions", body, "", key, 201)["runId"]
	}
	revised := refresh(181, "completed", "checked-source", completion["registerRevisionId"])
	sameOperation := prepare("verified-correction", run["runId"])
	assertCompletion(sameOperation, 0, 1)
	refresh(182, "voided", "void-source", revised["registerRevisionId"])
	assertCompletion(prepare("voided-report", sameOperation), 1, 0)
	assertCompletion(run["runId"], 0, 1)
}

func TestOpeningReportFollowsFrozenPatientAcrossSessions(t *testing.T) {
	admin, runtime := fundingTestDatabase(t)
	happened := seedOutcomeCases(t, admin)
	seedSessionReport(t, admin)
	fundingTestExec(t, admin, `
		INSERT INTO reporting_cohort (facility_id,id,cohort_key,definition_ref,inclusion_window,analysis_cutoff_at,defined_by_staff_id,defined_at)
		SELECT facility_id,id(881),'patient-follow-up',definition_ref,inclusion_window,analysis_cutoff_at,defined_by_staff_id,defined_at
		FROM reporting_cohort WHERE id=id(880);
		INSERT INTO reporting_cohort_session (facility_id,cohort_id,session_id,staffed_slot,eligibility,reason_ref,captured_at)
		SELECT facility_id,id(881),session_id,staffed_slot,
		       CASE WHEN session_id=id(53) THEN 'excluded' ELSE eligibility END,reason_ref,captured_at
		FROM reporting_cohort_session WHERE cohort_id=id(880);
		INSERT INTO reporting_cohort_case (facility_id,cohort_id,case_id,entry_at,eligibility,reason_ref,captured_at)
		SELECT facility_id,id(881),case_id,entry_at,eligibility,reason_ref,captured_at
		FROM reporting_cohort_case WHERE cohort_id=id(880) AND case_id=id(40);
	`)
	clerk := openingTestCall(t, runtime, "clerk")
	clerk("POST", "/cases/"+fundingTestID(40)+"/outcomes", registerTestBody(180, happened, "completed"),
		outcomeCaseVersion(t, runtime, "clerk", fundingTestID(40)), "procedure-in-excluded-session", 201)
	reportPath := "/reports/sessions"
	body := strings.Replace(postSessionReportBody(reportTestCutoff(t, admin), nil), fundingTestID(880), fundingTestID(881), 1)
	run := clerk("POST", reportPath, body, "", "patient-follow-up", 201)
	for metric, want := range map[string]struct{ numerator, denominator, excluded string }{
		"completed_patient_wait_days":              {"", "1", "0"},
		"censored_patient_wait_days":               {"0", "0", "0"},
		"cases_without_register_outcome":           {"0", "1", "0"},
		"completed_operations_per_staffed_session": {"0", "1", "1"},
	} {
		var numerator, denominator, excluded string
		err := admin.QueryRowContext(t.Context(), `
			SELECT trim_scale(numerator)::text, trim_scale(denominator)::text, excluded_count::text
			FROM casebaton.report_measure WHERE run_id=$1 AND metric_key=$2 AND stratum_key='all'
		`, run["runId"], metric).Scan(&numerator, &denominator, &excluded)
		if err != nil {
			t.Fatal(err)
		}
		if (want.numerator != "" && numerator != want.numerator) || denominator != want.denominator || excluded != want.excluded {
			t.Errorf("%s = %s/%s with %s excluded, want %+v", metric, numerator, denominator, excluded, want)
		}
	}
	query := reportPath + "?cohortId=" + fundingTestID(881)
	if measure := reportMetric(t, clerk("GET", query, "", "", "", 200), "completed_patient_wait_days"); measure["suppressed"] != true || measure["denominator"] != nil {
		t.Fatalf("single patient leaked: %v", measure)
	}
	openingTestCall(t, runtime, "liaison")("GET", query, "", "", "", 403)
}

func TestOpeningReportSeparatesVacatedSlotFromDisplacedPatient(t *testing.T) {
	admin, runtime := fundingTestDatabase(t)
	displacedOperation := seedOutcomeCases(t, admin)
	path := submittedMoveForReadback(t, admin, runtime)
	publishMoveDestination(t, admin, 50)
	booker := openingTestCall(t, runtime, "booker")
	booker("POST", path, readbackBody(t, admin, "confirmed", "released", "booked", 862, 863), `"2"`, "confirm-before-outcomes", 201)
	seedSessionReport(t, admin)
	fundingTestExec(t, admin, `
		-- Reuse the confirmed move and release from the real booking workflow
		-- at fixed relative times before the analysis cutoff.
		UPDATE theatre_session SET slot=CASE id
		    WHEN fixture.id(50) THEN tstzrange(now()-interval '3 days 5 hours',now()-interval '3 days 4 hours','[)')
		    ELSE tstzrange(now()-interval '3 days 3 hours',now()-interval '3 days 2 hours','[)') END
		WHERE id IN (id(50),id(51));
		ALTER TABLE booking_endpoint DISABLE TRIGGER keep_history;
		UPDATE booking_endpoint e SET slot=tstzrange(lower(s.slot), lower(s.slot)+interval '40 minutes','[)')
		FROM theatre_session s WHERE s.id=e.session_id AND s.id IN (fixture.id(50),fixture.id(51));
		ALTER TABLE booking_endpoint ENABLE TRIGGER keep_history;
		ALTER TABLE booking_move DISABLE TRIGGER booking_move_transition;
		UPDATE booking_move SET submitted_at=now()-interval '3 days 12 hours';
		ALTER TABLE booking_move ENABLE TRIGGER booking_move_transition;
		ALTER TABLE move_reconciliation DISABLE TRIGGER keep_history;
		UPDATE move_reconciliation SET verified_at=now()-interval '3 days 10 hours';
		ALTER TABLE move_reconciliation ENABLE TRIGGER keep_history;
		ALTER TABLE capacity_release DISABLE TRIGGER keep_history;
		UPDATE capacity_release SET released_at=now()-interval '3 days 14 hours' WHERE id=id(804);
		ALTER TABLE capacity_release ENABLE TRIGGER keep_history;
		INSERT INTO booking_endpoint (facility_id,id,source_observation_id,verifier_staff_id,observed_at,disposition,session_id,room_id,slot)
		SELECT e.facility_id,fixture.id(901),fixture.id(84),fixture.id(12),now()-interval '3 days 9 hours',
		       'vacant',e.session_id,e.room_id,e.slot FROM booking_move m
		JOIN booking_endpoint e ON e.id=m.expected_origin_endpoint_id;
		INSERT INTO capacity_release (facility_id,id,endpoint_id,source_observation_id,released_by_staff_id,reason_code,released_at)
		VALUES (id(1),id(902),id(901),id(84),id(12),'vacated',now()-interval '3 days 9 hours');
		INSERT INTO opening (facility_id,id,release_id,destination_endpoint_id,approved_by_staff_id,approved_at,usable_until,resource_check_ref)
		VALUES (id(1),id(903),id(902),id(901),id(12),now()-interval '3 days 9 hours',now()-interval '3 days 8 hours','fresh checks');
		INSERT INTO reporting_cohort_session (facility_id,cohort_id,session_id,staffed_slot,eligibility,reason_ref,captured_at)
		SELECT facility_id,fixture.id(880),id,slot,'included','signed-roster',now()-interval '4 days'
		FROM theatre_session WHERE id IN (fixture.id(50),fixture.id(51));
	`)
	slotPath := strings.TrimSuffix(path, "/reconciliations") + "/slot-dispositions"
	slot := fmt.Sprintf(`{"endpointKind":"origin","sourceObservationId":%q,"disposition":"staffed_opening","successorOpeningId":%q}`, fundingTestID(186), fundingTestID(903))
	reopened := booker("POST", slotPath, slot, `"3"`, "re-opened", 201)
	clerk := openingTestCall(t, runtime, "clerk")
	reportPath := "/reports/sessions"
	first := clerk("POST", reportPath, postSessionReportBody(reportTestCutoff(t, admin), nil), "", "successor-openings", 201)
	assertSavedReportCount := func(run any, metric string, want, population int) {
		t.Helper()
		var count, denominator int
		if err := admin.QueryRowContext(t.Context(), `
			SELECT numerator,denominator FROM casebaton.report_measure
			WHERE run_id=$1 AND metric_key=$2 AND stratum_key='all'
		`, run, metric).Scan(&count, &denominator); err != nil {
			t.Fatal(err)
		}
		if count != want || denominator != population {
			t.Errorf("%s = %d/%d, want %d/%d", metric, count, denominator, want, population)
		}
	}
	assertSavedReportCount(first["runId"], "unresolved_move_slot_dispositions", 2, 2)
	assertSavedReportCount(first["runId"], "censored_vacated_slot_chains", 1, 1)
	assertSavedReportCount(first["runId"], "completed_displaced_cases", 0, 1)
	assertSavedReportCount(first["runId"], "censored_displaced_cases", 1, 1)
	var movedOperation time.Time
	if err := admin.QueryRowContext(t.Context(), `SELECT lower(slot) FROM casebaton.theatre_session WHERE id=fixture.id(50)`).Scan(&movedOperation); err != nil {
		t.Fatal(err)
	}
	movedCase := fundingTestID(41)
	movedBody := registerTestBody(182, movedOperation, "completed")
	movedBody = strings.Replace(movedBody, fundingTestID(53), fundingTestID(50), 1)
	movedBody = strings.Replace(movedBody, `"register-1"`, `"register-moved","moveId":"`+strings.Split(slotPath, "/")[2]+`"`, 1)
	clerk("POST", "/cases/"+movedCase+"/outcomes", movedBody, outcomeCaseVersion(t, runtime, "clerk", movedCase), "moved-operation", 201)

	correction := fmt.Sprintf(`{"endpointKind":"origin","sourceObservationId":%q,"disposition":"idle","previousRevisionId":%q}`, fundingTestID(186), reopened["slotRevisionId"])
	idle := booker("POST", slotPath, correction, `"3"`, "expired-idle", 201)
	second := clerk("POST", reportPath, postSessionReportBody(reportTestCutoff(t, admin), first["runId"]), "", "idle-chain", 201)
	assertSavedReportCount(second["runId"], "idle_vacated_slot_chains", 1, 1)
	assertSavedReportCount(second["runId"], "unresolved_move_slot_dispositions", 0, 2)
	assertSavedReportCount(second["runId"], "censored_vacated_slot_chains", 0, 1)
	assertSavedReportCount(second["runId"], "censored_displaced_cases", 1, 1)
	var advancedDays float64
	var advancedCases int
	if err := admin.QueryRowContext(t.Context(), `
		SELECT numerator,denominator FROM casebaton.report_measure
		WHERE run_id=$1 AND metric_key='verified_date_advancement_days' AND stratum_key='all'
	`, second["runId"]).Scan(&advancedDays, &advancedCases); err != nil {
		t.Fatal(err)
	}
	if advancedCases != 1 || advancedDays < 0.083 || advancedDays > 0.084 {
		t.Fatalf("verified advance = %f days across %d cases, want 2 hours across one case", advancedDays, advancedCases)
	}

	correction = fmt.Sprintf(`{"endpointKind":"origin","sourceObservationId":%q,"disposition":"closed","previousRevisionId":%q}`, fundingTestID(186), idle["slotRevisionId"])
	closed := booker("POST", slotPath, correction, `"3"`, "capacity-removed", 201)
	clerk("POST", "/cases/"+fundingTestID(40)+"/outcomes", registerTestBody(180, displacedOperation, "completed"),
		outcomeCaseVersion(t, runtime, "clerk", fundingTestID(40)), "displaced-operation", 201)
	third := clerk("POST", reportPath, postSessionReportBody(reportTestCutoff(t, admin), second["runId"]), "", "completed-after-displacement", 201)
	assertSavedReportCount(third["runId"], "closed_vacated_slot_chains", 1, 1)
	assertSavedReportCount(third["runId"], "idle_vacated_slot_chains", 0, 1)
	assertSavedReportCount(third["runId"], "completed_displaced_cases", 1, 1)
	assertSavedReportCount(third["runId"], "censored_displaced_cases", 0, 1)
	assertSavedReportCount(first["runId"], "censored_displaced_cases", 1, 1)
	read := clerk("GET", reportPath+"?cohortId="+fundingTestID(880), "", "", "", 200)
	if row := reportMetric(t, read, "completed_displaced_cases"); row["suppressed"] != true || row["numerator"] != nil {
		t.Fatalf("one displaced patient leaked: %v", row)
	}
	seedReportSuccessorMove(t, admin)
	correction = fmt.Sprintf(`{"endpointKind":"origin","sourceObservationId":%q,"disposition":"staffed_opening",
		"successorOpeningId":%q,"previousRevisionId":%q}`, fundingTestID(186), fundingTestID(903), closed["slotRevisionId"])
	booker("POST", slotPath, correction, `"3"`, "attach-successor", 201)
	var successorOperation time.Time
	if err := admin.QueryRowContext(t.Context(), `SELECT lower(slot) FROM casebaton.theatre_session WHERE id=fixture.id(51)`).Scan(&successorOperation); err != nil {
		t.Fatal(err)
	}
	successorCase := fundingTestID(42)
	successorBody := registerTestBody(181, successorOperation, "completed")
	successorBody = strings.Replace(successorBody, fundingTestID(53), fundingTestID(51), 1)
	successorBody = strings.Replace(successorBody, `"register-1"`, `"register-successor","moveId":"`+fundingTestID(917)+`"`, 1)
	clerk("POST", "/cases/"+successorCase+"/outcomes", successorBody, outcomeCaseVersion(t, runtime, "clerk", successorCase), "successor-operation", 201)
	fourth := clerk("POST", reportPath, postSessionReportBody(reportTestCutoff(t, admin), third["runId"]), "", "successor-tail", 201)
	assertSavedReportCount(fourth["runId"], "censored_vacated_slot_chains", 1, 1)
	correction = fmt.Sprintf(`{"endpointKind":"origin","sourceObservationId":%q,"disposition":"idle"}`, fundingTestID(186))
	booker("POST", "/moves/"+fundingTestID(917)+"/slot-dispositions", correction, `"3"`, "successor-origin-idle", 201)
	fifth := clerk("POST", reportPath, postSessionReportBody(reportTestCutoff(t, admin), fourth["runId"]), "", "successor-tail-idle", 201)
	assertSavedReportCount(fifth["runId"], "idle_vacated_slot_chains", 1, 1)
	assertSavedReportCount(fifth["runId"], "censored_vacated_slot_chains", 0, 1)

}

// Add the already reconciled replacement from the next source list. This
// synthetic history backdates the offer and move while retaining scoped keys.
func seedReportSuccessorMove(t *testing.T, admin *sql.DB) {
	t.Helper()
	fundingTestExec(t, admin, `
		INSERT INTO person (facility_id,id) VALUES (id(1),id(32));
		INSERT INTO operative_case (facility_id,id,person_id,practice_id,clinical_owner_id,procedure_code,
		                             side,plan_ref,priority,waiting_since,waiting_list_ref)
		VALUES (id(1),id(42),id(32),id(21),id(13),'CATARACT','left','A','routine',now()-interval '30 days','W3');
		INSERT INTO booking (facility_id,id,case_id) VALUES (id(1),id(904),id(42)),(id(1),id(905),id(42));
		INSERT INTO booking_observation (facility_id,id,case_id,booking_id,session_id,source_observation_id,room_id,surgeon_id,
		                                 slot,listed_procedure,listed_side,disposition)
		SELECT facility_id,fixture.id(x.ref),fixture.id(42),fixture.id(x.booking),s.id,fixture.id(84),room_id,surgeon_id,
		       tstzrange(lower(slot),lower(slot)+interval '40 minutes','[)'),'CATARACT','left',x.disposition
		FROM theatre_session s JOIN (VALUES (54,906,904,'booked'),(54,907,904,'cancelled'),(51,908,905,'booked'))
		     x(session,ref,booking,disposition) ON s.id=fixture.id(x.session);
		UPDATE booking SET current_observation_id=CASE WHEN id=fixture.id(904) THEN fixture.id(907) ELSE fixture.id(908) END
		WHERE id IN (fixture.id(904),fixture.id(905));
		INSERT INTO booking_endpoint (facility_id,id,source_observation_id,verifier_staff_id,observed_at,disposition,
		                              session_id,room_id,slot,case_id,booking_id,booking_observation_id)
		SELECT facility_id,fixture.id(x.endpoint),source_observation_id,fixture.id(12),now()-interval '3 days 7 hours',
		       x.disposition,session_id,room_id,slot,case_id,booking_id,o.id
		FROM booking_observation o JOIN (VALUES (906,909,'booked'),(907,910,'released'),(908,911,'booked'))
		     x(observation,endpoint,disposition) ON o.id=fixture.id(x.observation);
		INSERT INTO reserve_permission (facility_id,id,case_id,version,decision,respondent_ref,authority_ref,channel,verified_channel_ref,captured_by_staff_id)
		VALUES (id(1),id(912),id(42),1,'opted_in','patient','checked','phone','verified-phone',id(10));
		INSERT INTO eligibility_decision (facility_id,id,case_id,opening_id,policy_id,permission_id,gate,reason_code,evaluated_by_staff_id)
		VALUES (id(1),id(913),id(42),id(903),id(27),id(912),'offer','ready',id(10)),
		       (id(1),id(914),id(42),id(903),id(27),id(912),'submit','ready',id(12));
		ALTER TABLE offer DISABLE TRIGGER USER;
		INSERT INTO offer (facility_id,id,case_id,person_id,opening_id,eligibility_id,origin_endpoint_id,destination_endpoint_id,
		                   clerk_staff_id,opened_at,expires_at)
		VALUES (id(1),id(915),id(42),id(32),id(903),id(913),id(909),id(901),id(10),now()-interval '3 days 8 hours 50 minutes',now()-interval '3 days 8 hours 10 minutes');
		INSERT INTO offer_response (facility_id,id,offer_id,decision,respondent_ref,authority_ref,witnessed_by_staff_id,responded_at)
		VALUES (id(1),id(916),id(915),'accepted','patient','checked',id(10),now()-interval '3 days 8 hours 40 minutes');
		UPDATE offer SET state='accepted',response_id=id(916),version=2 WHERE id=id(915);
		ALTER TABLE offer ENABLE TRIGGER USER;
		ALTER TABLE booking_move DISABLE TRIGGER USER;
		INSERT INTO booking_move (facility_id,id,offer_id,case_id,state,reconciliation_owner_staff_id,executor_staff_id,execution_mode,
		                          created_at,submitted_at,submission_eligibility_id,expected_origin_endpoint_id,expected_destination_endpoint_id)
		VALUES (id(1),id(917),id(915),id(42),'submitted',id(12),id(12),'staff',now()-interval '3 days 8 hours 40 minutes',
		        now()-interval '3 days 8 hours 30 minutes',id(914),id(909),id(901));
		INSERT INTO move_reconciliation (facility_id,id,move_id,outcome,origin_endpoint_id,destination_endpoint_id,
		                                 verified_by_staff_id,verified_at,finality_ref)
		VALUES (id(1),id(918),id(917),'confirmed',id(910),id(911),id(12),now()-interval '3 days 7 hours','source/successor-readback');
		UPDATE booking_move SET state='confirmed',reconciliation_id=id(918),version=3 WHERE id=id(917);
		ALTER TABLE booking_move ENABLE TRIGGER USER;
		UPDATE opening SET state='filled',filled_by_move_id=id(917),filled_at=now()-interval '3 days 7 hours',version=2
		WHERE id=id(903);
	`)
}

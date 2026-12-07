package staff

import (
	"database/sql"
	"encoding/json"
	"fmt"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/nyashahama/casebaton/internal/staff/offers"
)

func patientContactPath(t *testing.T, admin, runtime *sql.DB) string {
	t.Helper()
	path := submittedMoveForReadback(t, admin, runtime)
	fundingTestExec(t, admin, `
		UPDATE site_control SET contact_enabled=true WHERE facility_id=id(1);
		INSERT INTO staff_grant (facility_id,staff_id,capability,role_code,scope_kind,granted_by,valid_from)
		SELECT id(1),id(actor),cap,'theatre_staff','facility',id(13),now()
		FROM (VALUES (10,'authorise_patient_contact'),(10,'record_patient_contact'),(12,'record_patient_contact'),
		             (13,'record_patient_contact'),(13,'supervise_patient_contact'),(13,'view_case')) g(actor,cap);
	`)
	return strings.TrimSuffix(path, "/reconciliations") + "/patient-contact"
}

func confirmContactMove(t *testing.T, admin, runtime *sql.DB, path string) {
	t.Helper()
	publishMoveDestination(t, admin, 50)
	openingTestCall(t, runtime, "booker")("POST", strings.TrimSuffix(path, "/patient-contact")+"/reconciliations",
		readbackBody(t, admin, "confirmed", "released", "booked", 862, 863), "\"2\"", "confirmed", 201)
}

func patientContactTestResult(t *testing.T, reply *httptest.ResponseRecorder, status int) map[string]any {
	t.Helper()
	var data map[string]any
	if reply.Code != status || json.Unmarshal(reply.Body.Bytes(), &data) != nil {
		t.Fatalf("got %d wanted %d: %s", reply.Code, status, reply.Body)
	}
	return data
}

func patientContactBody() string {
	return fmt.Sprintf(`{"bookingId":%q,"bookingObservationId":%q,"permissionId":%q,"recipientRef":"patient","recipientAuthorityRef":"checked","verifiedChannelRef":"verified-phone"}`,
		fundingTestID(861), fundingTestID(863), fundingTestID(821))
}

func patientContactJournalDir(t *testing.T) string {
	t.Helper()
	dir := testBookingJournalDir(t)
	if err := os.WriteFile(filepath.Join(dir, "generation"), []byte("1\n"), 0600); err != nil {
		t.Fatal(err)
	}
	return dir
}

func patientContactJournalSite(t *testing.T, dir string) Site {
	t.Helper()
	journal, err := offers.OpenBookingJournal(dir)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { journal.Close() })
	return Site{FacilityID: fundingTestID(1), FacilityCode: "F1",
		Accounts: map[string]string{"clerk": "fixture-only"}, BookingJournal: journal}
}

func TestOpeningPatientContactStopsDuringRecovery(t *testing.T) {
	admin, runtime := fundingTestDatabase(t)
	path := patientContactPath(t, admin, runtime)
	confirmContactMove(t, admin, runtime, path)
	dir := patientContactJournalDir(t)
	if err := os.WriteFile(filepath.Join(dir, "generation"), []byte("2\n"), 0600); err != nil {
		t.Fatal(err)
	}
	clerk := staffTestRequestForSite(t, runtime, "clerk", patientContactJournalSite(t, dir))
	view := patientContactTestResult(t, clerk("GET", path, "", "", "", ""), 200)
	if view["contactStatus"] != "suppressed" || view["reason"] != "effects_fenced" {
		t.Fatalf("contact looked ready during recovery: %v", view)
	}
	blocked := patientContactTestResult(t, clerk("POST", path, patientContactBody(), "\"3\"", "fenced", ""), 409)
	if blocked["code"] != "effects_fenced" {
		t.Fatalf("wrong reason for blocking contact: %v", blocked)
	}
}

func TestOpeningPatientContactIsOneTimeAndRecordsWitnessResult(t *testing.T) {
	admin, runtime := fundingTestDatabase(t)
	path := patientContactPath(t, admin, runtime)
	dir := patientContactJournalDir(t)
	clerk := staffTestRequestForSite(t, runtime, "clerk", patientContactJournalSite(t, dir))
	body := patientContactBody()
	patientContactTestResult(t, clerk("POST", path, body, "\"2\"", "unconfirmed", ""), 409)
	confirmContactMove(t, admin, runtime, path)
	patientContactTestResult(t, clerk("POST", path, body, "\"2\"", "stale-version", ""), 412)
	patientContactTestResult(t, staffTestRequest(t, runtime, "booker")("POST", path, body, "\"3\"", "no-permission", ""), 403)
	patientContactTestResult(t, clerk("POST", path, strings.Replace(body, "verified-phone", "unknown", 1), "\"3\"", "wrong-channel", ""), 422)
	first := patientContactTestResult(t, clerk("POST", path, body, "\"3\"", "authorise", ""), 201)
	instruction, ok := first["instruction"].(map[string]any)
	if first["contactStatus"] != "authorised" || !ok ||
		instruction["bookingObservationId"] != fundingTestID(863) || instruction["bookingId"] != fundingTestID(861) ||
		instruction["channel"] != "phone" || instruction["startsAt"] == nil || instruction["usableUntil"] == nil ||
		first["followUpTaskId"] == nil || first["nextReviewAt"] == nil {
		t.Fatalf("fresh authorization needs the current appointment, channel and owned follow-up: %v", first)
	}
	attempt := first["attemptId"].(string)
	restarted := staffTestRequestForSite(t, runtime, "clerk", patientContactJournalSite(t, dir))
	for _, replay := range []struct {
		reply  *httptest.ResponseRecorder
		Status int `json:"-"`
	}{
		{clerk("POST", path, body, "\"3\"", "authorise", ""), 201},
		{restarted("POST", path, body, "\"3\"", "second-key", ""), 201},
		{restarted("GET", "/command-receipt", "", "", "authorise", "authorise_patient_contact"), 200},
	} {
		data := patientContactTestResult(t, replay.reply, replay.Status)
		if data["contactStatus"] != "verify_contact_record" || data["attemptId"] != attempt || data["instruction"] != nil ||
			strings.Contains(replay.reply.Body.String(), "verified-phone") {
			t.Fatalf("retry or receipt exposed contact details: %v", data)
		}
	}
	outcomes := path + "/" + attempt + "/outcomes"
	delivered := `{"outcome":"delivered","resultRef":"source/verified-delivery"}`
	patientContactTestResult(t, staffTestRequest(t, runtime, "booker")("POST", outcomes, delivered, "\"3\"", "other-staff", ""), 403)
	result := patientContactTestResult(t, clerk("POST", outcomes, delivered, "\"3\"", "delivered", ""), 201)
	again := patientContactTestResult(t, clerk("POST", outcomes, delivered, "\"3\"", "delivered", ""), 201)
	patientContactTestResult(t, clerk("POST", outcomes, delivered, "\"3\"", "duplicate", ""), 409)
	if result["outcome"] != "delivered" || result["outcomeId"] == nil || result["commandId"] != again["commandId"] {
		t.Fatalf("delivered result and replay: %v %v", result, again)
	}
	history := patientContactTestResult(t, restarted("GET", path, "", "", "", ""), 200)
	if history["outcome"] != "delivered" || history["attemptId"] != attempt || history["instruction"] != nil ||
		history["nextReviewAt"] != nil || restarted("GET", path, "", "", "", "").Header().Get("ETag") != "\"3\"" {
		t.Fatalf("history after delivery: %v", history)
	}
	fundingTestExec(t, admin, `
		UPDATE staff_grant SET revoked_at=clock_timestamp(),revoked_by=id(13)
		WHERE staff_id=id(10) AND capability='authorise_patient_contact';
	`)
	patientContactTestResult(t, clerk("POST", path, body, "\"3\"", "authorise", ""), 403)
	patientContactTestResult(t, clerk("GET", "/command-receipt", "", "", "authorise", "authorise_patient_contact"), 403)
}

func TestOpeningPatientContactOrphanMarkerRequiresOwnedCallback(t *testing.T) {
	admin, runtime := fundingTestDatabase(t)
	path := patientContactPath(t, admin, runtime)
	confirmContactMove(t, admin, runtime, path)
	dir := patientContactJournalDir(t)
	site := patientContactJournalSite(t, dir)
	clerk := staffTestRequestForSite(t, runtime, "clerk", site)
	// Represent a journal marker that survived database recovery.
	moveID := strings.Split(path, "/")[2]
	if err := os.WriteFile(filepath.Join(dir, fundingTestID(1)+"-"+moveID+".contact"), []byte("1\n"), 0600); err != nil {
		t.Fatal(err)
	}
	for _, key := range []string{"orphan", "orphan", "second-key"} {
		res := patientContactTestResult(t, clerk("POST", path, patientContactBody(), "\"3\"", key, ""), 201)
		if res["contactStatus"] != "verify_contact_record" || res["instruction"] != nil || res["attemptId"] != nil ||
			res["followUpTaskId"] == nil || res["ownerStaffId"] == nil || res["nextReviewAt"] == nil {
			t.Fatalf("orphan marker must lead to human review: %v", res)
		}
	}
}

func TestOpeningPatientContactUsesAuthoritativeBookingAndPermission(t *testing.T) {
	admin, runtime := fundingTestDatabase(t)
	path := patientContactPath(t, admin, runtime)
	confirmContactMove(t, admin, runtime, path)
	clerk := staffTestRequestForSite(t, runtime, "clerk", patientContactJournalSite(t, patientContactJournalDir(t)))
	body := patientContactBody()
	patientContactTestResult(t, clerk("POST", path, strings.Replace(body, fundingTestID(863), fundingTestID(862), 1), "\"3\"", "wrong-booking", ""), 412)
	fundingTestExec(t, admin, `
		INSERT INTO reserve_permission (facility_id,case_id,version,previous_id,decision,respondent_ref,authority_ref,captured_by_staff_id)
		VALUES (id(1),id(41),2,id(821),'withdrawn','patient','checked',id(10));
	`)
	followup := patientContactTestResult(t, clerk("POST", path, body, "\"3\"", "withdrawn", ""), 201)
	if followup["contactStatus"] != "suppressed" || followup["reason"] != "permission_changed" ||
		followup["followUpTaskId"] == nil || followup["nextReviewAt"] == nil || followup["instruction"] != nil {
		t.Fatalf("withdrawal must suppress the official date and route follow-up: %v", followup)
	}
}

func TestOpeningPatientContactSuppressionSurvivesSiteAndSourceChanges(t *testing.T) {
	admin, runtime := fundingTestDatabase(t)
	path := patientContactPath(t, admin, runtime)
	confirmContactMove(t, admin, runtime, path)
	dir := patientContactJournalDir(t)
	clerk := staffTestRequestForSite(t, runtime, "clerk", patientContactJournalSite(t, dir))
	body := patientContactBody()
	fundingTestExec(t, admin, `UPDATE site_control SET contact_enabled=false WHERE facility_id=id(1)`)
	detail := patientContactTestResult(t, clerk("GET", path, "", "", "", ""), 200)
	if detail["contactStatus"] != "suppressed" || detail["reason"] != "contact_disabled" {
		t.Fatalf("site contact switch must be visible: %v", detail)
	}
	patientContactTestResult(t, clerk("POST", path, body, "\"3\"", "disabled", ""), 409)

	fundingTestExec(t, admin, `
		UPDATE site_control SET contact_enabled=true WHERE facility_id=id(1);
		INSERT INTO work_task (facility_id,id,case_id,requirement_kind,context_kind,owner_staff_id,due_at)
		VALUES (id(1),id(991),id(41),'clinical_contact_hold','case',id(13),clock_timestamp()+interval '10 minutes');
		INSERT INTO contact_hold (facility_id,id,case_id,hold_kind,recorded_by_staff_id,evidence_ref,follow_up_task_id)
		VALUES (id(1),id(992),id(41),'clinical',id(13),'source/clinical-hold',id(991));
	`)
	held := patientContactTestResult(t, clerk("POST", path, body, "\"3\"", "held", ""), 201)
	if held["contactStatus"] != "suppressed" || held["reason"] != "contact_held" || held["instruction"] != nil {
		t.Fatalf("clinical hold must block authorisation: %v", held)
	}
	fundingTestExec(t, admin, `
		INSERT INTO contact_hold_release (facility_id,hold_id,authorised_by_staff_id,evidence_ref)
		VALUES (id(1),id(992),id(13),'source/clinical-release');
	`)
	released := patientContactTestResult(t, clerk("GET", path, "", "", "", ""), 200)
	if released["contactStatus"] != "ready_for_verification" || released["bookingObservationId"] != fundingTestID(863) {
		t.Fatalf("released hold should let staff verify contact: %v", released)
	}
	fundingTestExec(t, admin, `
		INSERT INTO source_issue(facility_id,id,session_id,booking_id,reason,owner_id)
		VALUES (id(1),id(990),id(50),id(861),'missing_booking',id(12));
	`)
	disputed := patientContactTestResult(t, clerk("POST", path, body, "\"3\"", "disputed", ""), 201)
	if disputed["contactStatus"] != "suppressed" || disputed["reason"] != "booking_needs_readback" ||
		disputed["instruction"] != nil {
		t.Fatalf("an unresolved source report suppresses the official date: %v", disputed)
	}
	fundingTestExec(t, admin, `
		UPDATE source_issue SET resolved_at=clock_timestamp(),resolved_by=id(12),resolution_ref='source/checked' WHERE id=id(990);
		INSERT INTO source_observation (facility_id,id,epoch_id,observation_kind,source_locator,observed_at,observed_by)
		VALUES (id(1),id(993),id(23),'manual','source/later-change',clock_timestamp(),id(12));
		INSERT INTO booking_observation (facility_id,id,booking_id,case_id,session_id,source_observation_id,
		    room_id,surgeon_id,slot,listed_procedure,listed_side,disposition)
		SELECT facility_id,fixture.id(994),booking_id,case_id,session_id,fixture.id(993),
		    room_id,surgeon_id,slot,listed_procedure,listed_side,'cancelled'
		FROM booking_observation WHERE id=id(863);
		UPDATE booking SET current_observation_id=id(994) WHERE id=id(861);
	`)
	changed := patientContactTestResult(t, clerk("POST", path, body, "\"3\"", "moved-again", ""), 201)
	if changed["contactStatus"] != "suppressed" || changed["reason"] != "booking_changed" ||
		changed["followUpTaskId"] != held["followUpTaskId"] || changed["instruction"] != nil {
		t.Fatalf("later bookings must not reuse old confirmations: %v", changed)
	}
	moveID := strings.Split(path, "/")[2]
	_, err := os.Stat(filepath.Join(dir, fundingTestID(1)+"-"+moveID+".contact"))
	if !os.IsNotExist(err) {
		t.Fatalf("blocked inputs must not consume the journal marker: %v", err)
	}
}

func TestOpeningPatientContactAmbiguousWitnessKeepsCallbackAndChecksSupervisor(t *testing.T) {
	admin, runtime := fundingTestDatabase(t)
	path := patientContactPath(t, admin, runtime)
	confirmContactMove(t, admin, runtime, path)
	clerk := staffTestRequestForSite(t, runtime, "clerk", patientContactJournalSite(t, patientContactJournalDir(t)))
	permit := patientContactTestResult(t, clerk("POST", path, patientContactBody(), "\"3\"", "authorise", ""), 201)
	attempt := permit["attemptId"].(string)
	supervisor := staffTestRequest(t, runtime, "supervisor")
	outcomes := path + "/" + attempt + "/outcomes"
	ambiguous := `{"outcome":"ambiguous","resultRef":"source/connection-lost"}`
	result := patientContactTestResult(t, supervisor("POST", outcomes, ambiguous, "\"3\"", "ambiguous", ""), 201)
	if result["outcome"] != "ambiguous" || result["ownerStaffId"] != fundingTestID(12) ||
		result["followUpTaskId"] != permit["followUpTaskId"] || result["nextReviewAt"] == nil {
		t.Fatalf("ambiguous witness needs the existing, timed callback under the move owner: %v", result)
	}
	receipt := patientContactTestResult(t, supervisor("GET", "/command-receipt", "", "", "ambiguous", "record_patient_contact"), 200)
	if receipt["commandId"] != result["commandId"] || receipt["resultRef"] != nil {
		t.Fatalf("supervisor receipt disclosed evidence or lost the result: %v", receipt)
	}

	patientContactTestResult(t, supervisor("POST", outcomes, ambiguous, "\"3\"", "second-ambiguity", ""), 409)
	delivered := `{"outcome":"delivered","resultRef":"source/patient-confirmed-receipt"}`
	patientContactTestResult(t, supervisor("POST", outcomes, delivered, "\"3\"", "ambiguous", ""), 409)
	sameEvidence := `{"outcome":"delivered","resultRef":"source/connection-lost"}`
	duplicate := patientContactTestResult(t, supervisor("POST", outcomes, sameEvidence, "\"3\"", "same-evidence", ""), 409)
	if duplicate["code"] != "contact_result_reference_reused" {
		t.Fatalf("a later witness result requires its own evidence reference: %v", duplicate)
	}
	final := patientContactTestResult(t, supervisor("POST", outcomes, delivered, "\"3\"", "settled", ""), 201)
	replayed := patientContactTestResult(t, supervisor("POST", outcomes, delivered, "\"3\"", "settled", ""), 201)
	finalReceipt := patientContactTestResult(t, supervisor("GET", "/command-receipt", "", "", "settled", "record_patient_contact"), 200)
	original := patientContactTestResult(t, supervisor("GET", "/command-receipt", "", "", "ambiguous", "record_patient_contact"), 200)
	if final["outcome"] != "delivered" || final["outcomeId"] == result["outcomeId"] ||
		final["outcomeId"] != replayed["outcomeId"] || final["outcomeId"] != finalReceipt["outcomeId"] ||
		original["outcome"] != "ambiguous" || original["outcomeId"] != result["outcomeId"] {
		t.Fatalf("the original and later witness results must have distinct recoverable receipts: %v %v %v %v",
			final, replayed, finalReceipt, original)
	}
	history := patientContactTestResult(t, clerk("GET", path, "", "", "", ""), 200)
	if history["outcome"] != "delivered" || history["nextReviewAt"] != nil || final["followUpTaskId"] != nil {
		t.Fatalf("final delivery should resolve the callback: %v %v", final, history)
	}
	second := patientContactTestResult(t, clerk("POST", path, patientContactBody(), "\"3\"", "after-settlement", ""), 201)
	if second["contactStatus"] != "verify_contact_record" || second["instruction"] != nil || second["attemptId"] != attempt {
		t.Fatalf("settlement must not reauthorise contact: %v", second)
	}
	patientContactTestResult(t, supervisor("POST", outcomes, delivered, "\"3\"", "extra-final", ""), 409)
	fundingTestExec(t, admin, `
		UPDATE staff_grant SET revoked_at=clock_timestamp(),revoked_by=id(13)
		WHERE staff_id=id(13) AND capability='supervise_patient_contact';
	`)
	patientContactTestResult(t, supervisor("GET", "/command-receipt", "", "", "ambiguous", "record_patient_contact"), 403)
	patientContactTestResult(t, supervisor("POST", outcomes, ambiguous, "\"3\"", "ambiguous", ""), 403)
	patientContactTestResult(t, supervisor("GET", "/command-receipt", "", "", "settled", "record_patient_contact"), 403)
	patientContactTestResult(t, supervisor("POST", outcomes, delivered, "\"3\"", "settled", ""), 403)
}

func TestOpeningPatientContactConcurrentAuthorisationIssuesOnce(t *testing.T) {
	admin, runtime := fundingTestDatabase(t)
	path := patientContactPath(t, admin, runtime)
	confirmContactMove(t, admin, runtime, path)
	dir := patientContactJournalDir(t)
	requests := []staffTestSender{
		staffTestRequestForSite(t, runtime, "clerk", patientContactJournalSite(t, dir)),
		staffTestRequestForSite(t, runtime, "clerk", patientContactJournalSite(t, dir)),
	}
	start := make(chan struct{})
	replies := make(chan *httptest.ResponseRecorder, len(requests))
	for i, request := range requests {
		go func() {
			<-start
			replies <- request("POST", path, patientContactBody(), "\"3\"", fmt.Sprintf("concurrent-%d", i), "")
		}()
	}
	close(start)
	first := patientContactTestResult(t, <-replies, 201)
	second := patientContactTestResult(t, <-replies, 201)
	if first["instruction"] == nil {
		first, second = second, first
	}
	if first["contactStatus"] != "authorised" || first["instruction"] == nil ||
		second["contactStatus"] != "verify_contact_record" || second["instruction"] != nil ||
		first["attemptId"] == nil || first["attemptId"] != second["attemptId"] {
		t.Fatalf("concurrent requests should authorise one call: %v %v", first, second)
	}
}

func TestOpeningPatientContactCancellationSettlesUnresolvedWitness(t *testing.T) {
	admin, runtime := fundingTestDatabase(t)
	path := patientContactPath(t, admin, runtime)
	confirmContactMove(t, admin, runtime, path)
	clerk := staffTestRequestForSite(t, runtime, "clerk", patientContactJournalSite(t, patientContactJournalDir(t)))
	permit := patientContactTestResult(t, clerk("POST", path, patientContactBody(), "\"3\"", "authorise", ""), 201)
	outcomes := path + "/" + permit["attemptId"].(string) + "/outcomes"
	initial := patientContactTestResult(t, clerk("POST", outcomes,
		`{"outcome":"wrong_recipient","resultRef":"hospital/identity-mismatch"}`, "\"3\"", "wrong-recipient", ""), 201)
	final := patientContactTestResult(t, clerk("POST", outcomes,
		`{"outcome":"cancelled","resultRef":"hospital/no-disclosure-confirmed"}`, "\"3\"", "cancelled", ""), 201)
	detail := patientContactTestResult(t, clerk("GET", path, "", "", "", ""), 200)
	if initial["followUpTaskId"] == nil || final["outcome"] != "cancelled" || detail["outcome"] != "cancelled" || detail["nextReviewAt"] != nil {
		t.Fatalf("verified cancellation must close the original callback: %v %v %v", initial, final, detail)
	}
}

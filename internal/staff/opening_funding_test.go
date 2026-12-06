package staff

import (
	"database/sql"
	"encoding/json"
	"fmt"
	"net/http/httptest"
	"strings"
	"testing"
	"testing/fstest"
	"time"
)

// One cancelled Monday case leaves time for the patient originally booked on Wednesday.
func seedCandidateOpening(t *testing.T, admin *sql.DB) {
	t.Helper()
	fundingTestExec(t, admin, `
		INSERT INTO staff_grant (facility_id, staff_id, capability, role_code, scope_kind, case_id, granted_by, valid_from)
		VALUES (id(1),id(11),'verify_funding','funding_liaison','case',id(41),id(13),now());
		INSERT INTO case_assignment (facility_id,case_id,staff_id,duty,assigned_by)
		VALUES (id(1),id(41),id(11),'funding',id(13));
		INSERT INTO booking_observation (facility_id,id,booking_id,case_id,session_id,source_observation_id,room_id,surgeon_id,slot,
		        listed_procedure,listed_side,disposition)
		SELECT facility_id,fixture.id(801),booking_id,case_id,session_id,id(83),room_id,surgeon_id,slot,listed_procedure,listed_side,'cancelled'
		FROM booking_observation WHERE booking_observation.id=id(70);
		UPDATE booking SET current_observation_id=id(801) WHERE booking.id=id(60);
		INSERT INTO booking_endpoint (facility_id,id,source_observation_id,verifier_staff_id,disposition,session_id,room_id,slot,
		        case_id,booking_id,booking_observation_id)
		SELECT facility_id,fixture.id(802),source_observation_id,id(12),'released',session_id,room_id,slot,case_id,booking_id,booking_observation.id
		FROM booking_observation WHERE booking_observation.id=id(801);
		INSERT INTO booking_endpoint (facility_id,id,source_observation_id,verifier_staff_id,disposition,session_id,room_id,slot)
		SELECT facility_id,fixture.id(803),id(84),id(12),'vacant',session_id,room_id,slot
		FROM booking_observation WHERE booking_observation.id=id(801);
		INSERT INTO capacity_release (facility_id,id,endpoint_id,source_observation_id,released_by_staff_id,reason_code,
		        displaced_case_id,displaced_endpoint_id,follow_up_task_id)
		VALUES (id(1),id(804),id(803),id(84),id(12),'cancelled',id(40),id(802),id(100));
		INSERT INTO opening (facility_id,id,release_id,destination_endpoint_id,approved_by_staff_id,usable_until,resource_check_ref)
		VALUES (id(1),id(805),id(804),id(803),id(12),slot_start(0)-interval '1 hour','checked resources');
	`)
}

type staffTestSender func(method, path, body, version, key, operation string) *httptest.ResponseRecorder

func staffTestRequest(t *testing.T, db *sql.DB, actor string) staffTestSender {
	t.Helper()
	site := LocalSite{FacilityID: fundingTestID(1), FacilityCode: "F1", Accounts: map[string]string{actor: "fixture-only"}}
	return staffTestRequestForSite(t, db, actor, site)
}

func staffTestRequestForSite(t *testing.T, db *sql.DB, actor string, site LocalSite) staffTestSender {
	t.Helper()
	send := staffHTTPTestClient(t, Handler(db, site, fstest.MapFS{}))
	login := httptest.NewRequest("POST", "http://localhost/v1/login", strings.NewReader(fmt.Sprintf(`{"username":%q,"password":"fixture-only"}`, actor)))
	login.Header.Set("Content-Type", "application/json")
	signed := send(login)
	if signed.Code != 200 || len(signed.Result().Cookies()) != 1 {
		t.Fatalf("sign in as %s: %s", actor, signed.Body)
	}
	cookie := signed.Result().Cookies()[0]
	return func(method, path, body, version, key, operation string) *httptest.ResponseRecorder {
		t.Helper()
		req := httptest.NewRequest(method, "http://localhost/v1/facilities/F1"+path, strings.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("X-CSRF-Token", csrfToken(cookie.Value))
		req.Header.Set("If-Match", version)
		req.Header.Set("Idempotency-Key", key)
		req.Header.Set("Command-Operation", operation)
		req.AddCookie(cookie)
		return send(req)
	}
}

func openingTestCall(t *testing.T, db *sql.DB, actor string) func(method, path, body, version, key string, status int) map[string]any {
	t.Helper()
	send := staffTestRequest(t, db, actor)
	return func(method, path, body, version, key string, status int) map[string]any {
		t.Helper()
		out := send(method, path, body, version, key, "record_case_evidence")
		if out.Code != status {
			t.Fatalf("%s %s: got %d wanted %d: %s", method, path, out.Code, status, out.Body)
		}
		var reply map[string]any
		if err := json.Unmarshal(out.Body.Bytes(), &reply); err != nil {
			t.Fatal(err)
		}
		return reply
	}
}

func TestOpeningFundingSeparatesMondayFromWednesday(t *testing.T) {
	admin, runtime := fundingTestDatabase(t)
	seedCandidateOpening(t, admin)
	liaison := openingTestCall(t, runtime, "liaison")
	clerk := openingTestCall(t, runtime, "clerk")
	path := "/cases/" + fundingTestID(41)
	query := path + "?openingId=" + fundingTestID(805)
	liaison("GET", path+"?openingId=", "", "", "", 400)
	liaison("GET", query+"&bookingId="+fundingTestID(61), "", "", "", 400)
	liaison("GET", query+"&openingId="+fundingTestID(805), "", "", "", 400)
	current := liaison("GET", query, "", "", "", 200)
	if current["fundingStatus"] != "needs_verification" || current["openingId"] != fundingTestID(805) {
		t.Fatalf("Wednesday's proof was attached to Monday: %v", current)
	}
	caseVersion := func(view map[string]any) string { return fmt.Sprintf(`"%.0f"`, view["caseVersion"]) }
	day := current["bookingDate"].(string)
	monday, err := time.Parse(time.DateOnly, day)
	if err != nil {
		t.Fatal(err)
	}
	wednesday := monday.AddDate(0, 0, 2).Format(time.DateOnly)
	proof := func(date string, version int) string {
		body := fundingTestProof(t, date, time.Now().UTC().Add(-time.Minute).Truncate(time.Minute).Format(time.RFC3339), "MONDAY-REF")
		return strings.Replace(body, `"bookingId":"`+fundingTestID(60)+`"`,
			fmt.Sprintf(`"openingId":%q,"openingVersion":%d`, fundingTestID(805), version), 1)
	}
	part := path + "/evidence"
	clerk("POST", part, proof(day, 1), caseVersion(current), "clerk", 403)
	stale := liaison("POST", part, proof(day, 2), caseVersion(current), "wrong-opening", 412)
	if stale["code"] != "opening_version_changed" {
		t.Fatalf("opening version error: %v", stale)
	}
	uncovered := liaison("POST", part, proof(wednesday, 1), caseVersion(current), "off-date", 200)
	if uncovered["fundingStatus"] != "needs_verification" || uncovered["taskState"] != "open" {
		t.Fatalf("Wednesday evidence closed Monday's task: %v", uncovered)
	}
	body := proof(day, 1)
	saved := liaison("POST", part, body, caseVersion(uncovered), "monday", 200)
	replayed := liaison("POST", part, body, caseVersion(uncovered), "monday", 200)
	if saved["fundingStatus"] != "verified" || saved["taskId"] != uncovered["taskId"] ||
		saved["commandId"] != replayed["commandId"] || saved["caseUrl"] != "/v1/facilities/F1"+query {
		t.Fatalf("opening proof or recovery: %v %v", saved, replayed)
	}
	original := liaison("GET", path+"?bookingId="+fundingTestID(61), "", "", "", 200)
	if original["bookingId"] != fundingTestID(61) || original["openingId"] != nil {
		t.Fatalf("original booking changed: %v", original)
	}
	masked := clerk("GET", query, "", "", "", 200)
	if records, ok := masked["evidence"].([]any); !ok || len(records) != 0 {
		t.Fatalf("clerk could read a funding reference: %v", masked)
	}
	fundingTestExec(t, admin, `
		UPDATE opening SET state='withdrawn',version=2,withdrawn_at=clock_timestamp(),
		    withdrawn_by_staff_id=id(12),withdrawal_reason='room lost' WHERE opening.id=id(805);
	`)
	unavailable := liaison("GET", query, "", "", "", 200)
	if unavailable["holdReason"] != "opening_unavailable" || unavailable["fundingStatus"] != "needs_verification" {
		t.Fatalf("withdrawn opening remained funded: %v", unavailable)
	}
}

func TestOpeningReleasedBookingSuspendsItsReadinessTasks(t *testing.T) {
	admin, runtime := fundingTestDatabase(t)
	seedCandidateOpening(t, admin)
	liaison := openingTestCall(t, runtime, "liaison")
	path := "/cases/" + fundingTestID(41)
	bookingPath := path + "?bookingId=" + fundingTestID(61)
	openingPath := path + "?openingId=" + fundingTestID(805)
	observed := time.Now().UTC().Add(-time.Minute).Truncate(time.Minute).Format(time.RFC3339)
	saveProof := func(url, replacement, key string) map[string]any {
		t.Helper()
		current := liaison("GET", url, "", "", "", 200)
		body := fundingTestProof(t, current["bookingDate"].(string), observed, key)
		body = strings.Replace(body, `"bookingId":"`+fundingTestID(60)+`"`, replacement, 1)
		saved := liaison("POST", path+"/evidence", body, fmt.Sprintf(`"%.0f"`, current["caseVersion"]), key, 200)
		if saved["fundingStatus"] != "verified" {
			t.Fatalf("expected a verified funding task: %v", saved)
		}
		return saved
	}
	booking := saveProof(bookingPath, fmt.Sprintf(`"bookingId":%q`, fundingTestID(61)), "booking-funding")
	opening := saveProof(openingPath, fmt.Sprintf(`"openingId":%q,"openingVersion":1`, fundingTestID(805)), "opening-funding")
	publish := func(observation int, state string) {
		t.Helper()
		fundingTestExec(t, admin, fmt.Sprintf(`
			INSERT INTO booking_observation (facility_id,id,booking_id,case_id,session_id,source_observation_id,room_id,
			    surgeon_id,slot,listed_procedure,listed_side,disposition)
			SELECT facility_id,fixture.id(%d),booking_id,case_id,session_id,source_observation_id,room_id,
			       surgeon_id,slot,listed_procedure,listed_side,'%s'
			FROM booking_observation WHERE booking_observation.id=id(71);
			UPDATE booking SET current_observation_id=id(%d) WHERE booking.id=id(61);
		`, observation, state, observation))
	}
	state := func(taskID any) (string, *string) {
		t.Helper()
		var status string
		var evidence *string
		if err := admin.QueryRowContext(t.Context(), "SELECT state,evidence_id FROM casebaton.work_task WHERE id=$1", taskID).Scan(&status, &evidence); err != nil {
			t.Fatal(err)
		}
		return status, evidence
	}
	fundingTestExec(t, admin, `
		INSERT INTO work_task (facility_id,id,case_id,booking_id,requirement_kind,context_kind,owner_staff_id,due_at,state)
		VALUES (id(1),id(875),id(41),id(61),'clinical','booking',id(13),slot_start(2),'in_progress')
	`)
	publish(870, "cancelled")
	if status, _ := state(fundingTestID(875)); status != "withdrawn" {
		t.Errorf("released booking still has a clinical task in state %s", status)
	}
	if status, proof := state(booking["taskId"]); status != "withdrawn" || proof == nil {
		t.Fatalf("released booking funding = %s, historical proof = %v", status, proof)
	}
	queue := liaison("GET", "/worklist?sessionId=S13", "", "", "", 200)
	if items, ok := queue["items"].([]any); !ok || len(items) != 0 {
		t.Fatalf("released booking still needs verification on the worklist: %v", queue)
	}
	if status, proof := state(opening["taskId"]); status != "resolved" || proof == nil {
		t.Fatalf("separate opening funding changed to %s, proof = %v", status, proof)
	}
	publish(871, "cancelled")
	publish(872, "booked")
	if status, _ := state(fundingTestID(875)); status != "open" {
		t.Errorf("reinstated booking clinical task = %s", status)
	}
	if status, proof := state(booking["taskId"]); status != "open" || proof != nil {
		t.Fatalf("reinstated booking funding = %s, current proof = %v", status, proof)
	}
	var states string
	err := admin.QueryRowContext(t.Context(), "SELECT string_agg(state,',' ORDER BY version) FROM casebaton.task_revision WHERE task_id=$1", booking["taskId"]).Scan(&states)
	if err != nil || states != "open,resolved,withdrawn,open" {
		t.Fatalf("funding task history = %q: %v", states, err)
	}
	fundingTestExec(t, admin, `
		UPDATE work_task SET state='withdrawn',reason='review withdrawn by liaison',changed_by=id(11)
		WHERE (facility_id,booking_id,requirement_kind)=(id(1),id(61),'funding');
	`)
	publish(873, "deferred")
	publish(874, "booked")
	if status, _ := state(booking["taskId"]); status != "withdrawn" {
		t.Fatalf("reinstatement updated a manually withdrawn task: %s", status)
	}
}

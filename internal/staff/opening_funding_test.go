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
	h := Handler(db, site, fstest.MapFS{})
	login := httptest.NewRequest("POST", "http://localhost/v1/login", strings.NewReader(fmt.Sprintf(`{"username":%q,"password":"fixture-only"}`, actor)))
	login.Header.Set("Content-Type", "application/json")
	signed := httptest.NewRecorder()
	h.ServeHTTP(signed, login)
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
		out := httptest.NewRecorder()
		h.ServeHTTP(out, req)
		return out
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

package staff

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"testing/fstest"
	"time"
)

// This test uses the normal HTTP handler and the restricted PostgreSQL login.
func TestOpeningWorkflow(t *testing.T) {
	admin, runtime := fundingTestDatabase(t)
	fundingTestExec(t, admin, `
		INSERT INTO staff_grant (facility_id,staff_id,capability,role_code,scope_kind,granted_by,valid_from)
		SELECT id(1),id(12),capability,'theatre_lead','facility',id(13),now()
		FROM unnest(ARRAY['record_release_follow_up','approve_opening','withdraw_opening','manage_task','view_case']) capability;
	`)
	handler := Handler(runtime, LocalSite{
		FacilityID: fundingTestID(1), FacilityCode: "F1",
		Accounts: map[string]string{"booker": "local-test", "clerk": "local-test"},
	}, fstest.MapFS{})
	send := staffHTTPTestClient(t, handler)
	signIn := func(name string) (*http.Cookie, string) {
		t.Helper()
		login := httptest.NewRequest("POST", "http://localhost/v1/login",
			strings.NewReader(fmt.Sprintf(`{"username":%q,"password":"local-test"}`, name)))
		login.Header.Set("Content-Type", "application/json")
		reply := send(login)
		if reply.Code != 200 || len(reply.Result().Cookies()) != 1 {
			t.Fatalf("sign in as %s: %d", name, reply.Code)
		}
		cookie := reply.Result().Cookies()[0]
		return cookie, csrfToken(cookie.Value)
	}
	leadCookie, leadCSRF := signIn("booker")
	clerkCookie, clerkCSRF := signIn("clerk")
	call := func(method, path, body, key, operation string, cookie *http.Cookie, token string, status int, match ...string) map[string]any {
		t.Helper()
		request := httptest.NewRequest(method, "http://localhost/v1/facilities/F1"+path, strings.NewReader(body))
		request.Header.Set("Content-Type", "application/json")
		request.Header.Set("X-CSRF-Token", token)
		request.Header.Set("Idempotency-Key", key)
		request.Header.Set("Command-Operation", operation)
		if len(match) > 0 {
			request.Header.Set("If-Match", match[0])
		}
		request.AddCookie(cookie)
		response := send(request)
		if response.Code != status {
			t.Fatalf("%s %s got %d, want %d. %s", method, path, response.Code, status, response.Body)
		}
		var reply map[string]any
		if err := json.Unmarshal(response.Body.Bytes(), &reply); err != nil {
			t.Fatal(err)
		}
		return reply
	}

	releasePath := "/bookings/" + fundingTestID(60) + "/release-follow-up"
	published := call("GET", releasePath, "", "", "", leadCookie, leadCSRF, 200)
	if published["bookingObservationId"] != fundingTestID(70) || published["disposition"] != "booked" {
		t.Fatalf("current booking observation: %v", published)
	}
	call("GET", releasePath, "", "", "", clerkCookie, clerkCSRF, 403)
	// A missing list row can't make a booking a cancellation. Its current observation is still booked.
	body := fmt.Sprintf(`{"bookingObservationId":%q}`, fundingTestID(70))
	call("POST", releasePath, body, "still-booked", "", leadCookie, leadCSRF, 422)
	fundingTestExec(t, admin, `
		INSERT INTO booking_observation
			(facility_id,id,booking_id,case_id,session_id,source_observation_id,room_id,surgeon_id,slot,listed_procedure,listed_side,disposition)
		SELECT facility_id,fixture.id(260),booking_id,case_id,session_id,id(82),room_id,surgeon_id,slot,listed_procedure,listed_side,'cancelled'
		FROM booking_observation WHERE (facility_id,booking_observation.id)=(id(1),id(70));
		UPDATE booking SET current_observation_id=id(260) WHERE (facility_id,booking.id)=(id(1),id(60));
	`)
	call("POST", releasePath, body, "stale", "", leadCookie, leadCSRF, 412)
	body = fmt.Sprintf(`{"bookingObservationId":%q}`, fundingTestID(260))
	call("POST", releasePath, body, "denied", "", clerkCookie, clerkCSRF, 403)
	followUp := call("POST", releasePath, body, "release", "", leadCookie, leadCSRF, 201)
	again := call("POST", releasePath, body, "release", "", leadCookie, leadCSRF, 201)
	if followUp["commandId"] != again["commandId"] || followUp["taskId"] == nil || followUp["ownerStaffId"] != fundingTestID(12) {
		t.Fatalf("release follow-up or replay lost its identity: %v %v", followUp, again)
	}
	currentRelease := call("GET", releasePath, "", "", "", leadCookie, leadCSRF, 200)
	if currentRelease["bookingObservationId"] != fundingTestID(260) || currentRelease["followUpTaskId"] != followUp["taskId"] {
		t.Fatalf("released booking observation: %v", currentRelease)
	}
	var tasks, openings int
	err := admin.QueryRowContext(t.Context(), `SELECT
		(SELECT count(*) FROM casebaton.work_task WHERE requirement_kind='displacement_follow_up'),
		(SELECT count(*) FROM casebaton.opening)`).Scan(&tasks, &openings)
	if err != nil || tasks != 1 || openings != 0 {
		t.Fatalf("a release must create one follow-up and no opening: %d %d %v", tasks, openings, err)
	}

	// A second staff decision confirms the capacity and names the supporting record.
	taskPath := "/tasks/" + followUp["taskId"].(string)
	task := call("GET", taskPath, "", "", "", leadCookie, leadCSRF, 200)
	call("POST", taskPath+"/actions", `{"action":"resolve","reason":"hospital-follow-up/FU-28"}`,
		"completed-follow-up", "", leadCookie, leadCSRF, 200, fmt.Sprintf(`"%.0f"`, task["version"]))
	observed := time.Now().UTC().Add(-time.Minute).Format(time.RFC3339)
	cutoff := time.Now().UTC().Add(time.Hour).Format(time.RFC3339)
	openingBody := fmt.Sprintf(`{"followUpTaskId":%q,"bookingObservationId":%q,"resourceCheckRef":"resources-50","observedAt":%q,"usableUntil":%q}`,
		followUp["taskId"], fundingTestID(260), observed, cutoff)
	call("POST", "/openings", openingBody, "no-grant", "", clerkCookie, clerkCSRF, 403)
	expired := strings.Replace(openingBody, cutoff, observed, 1)
	call("POST", "/openings", expired, "expired-cutoff", "", leadCookie, leadCSRF, 422)

	// Race two staff requests for the same interval. Only one may register capacity.
	type attempt struct {
		key      string
		response *httptest.ResponseRecorder
	}
	results := make(chan attempt, 2)
	start := make(chan struct{})
	for _, key := range []string{"opening-a", "opening-b"} {
		go func() {
			<-start
			request := httptest.NewRequest("POST", "http://localhost/v1/facilities/F1/openings", strings.NewReader(openingBody))
			request.Header.Set("Content-Type", "application/json")
			request.Header.Set("X-CSRF-Token", leadCSRF)
			request.Header.Set("Idempotency-Key", key)
			request.AddCookie(leadCookie)
			response := send(request)
			results <- attempt{key, response}
		}()
	}
	close(start)
	first, second := <-results, <-results
	if first.response.Code == 409 {
		first, second = second, first
	}
	if first.response.Code != 201 || second.response.Code != 409 {
		t.Fatalf("capacity race: %d %s and %d %s", first.response.Code, first.response.Body, second.response.Code, second.response.Body)
	}
	var opening map[string]any
	if err := json.Unmarshal(first.response.Body.Bytes(), &opening); err != nil {
		t.Fatal(err)
	}
	replay := call("GET", "/command-receipt", "", first.key, "approve_opening", leadCookie, leadCSRF, 200)
	if opening["openingId"] == nil || replay["openingId"] != opening["openingId"] || opening["state"] != "staffed" {
		t.Fatalf("opening receipt: %v %v", opening, replay)
	}
	path := "/openings/" + opening["openingId"].(string)
	current := call("GET", path, "", "", "", leadCookie, leadCSRF, 200)
	if current["openingId"] != opening["openingId"] || current["state"] != "staffed" || current["version"] != float64(1) {
		t.Fatalf("current capacity: %v", current)
	}
	call("GET", path, "", "", "", clerkCookie, clerkCSRF, 403)
	call("POST", "/openings", openingBody, "opening-again", "", leadCookie, leadCSRF, 409)
	changedBody := strings.Replace(openingBody, "resources-50", "resources-51", 1)
	call("POST", "/openings", changedBody, first.key, "", leadCookie, leadCSRF, 409)
	var releases, audits int
	err = admin.QueryRowContext(t.Context(), `SELECT
		(SELECT count(*) FROM casebaton.capacity_release),
		(SELECT count(*) FROM casebaton.opening),
		(SELECT count(*) FROM casebaton.audit_event WHERE action='approve_opening')`).Scan(&releases, &openings, &audits)
	if err != nil || releases != 1 || openings != 1 || audits != 1 {
		t.Fatalf("expected one committed release, opening and audit: %d %d %d %v", releases, openings, audits, err)
	}
	// A later patient has an open offer, with claims on both intervals.
	fundingTestExec(t, admin, fmt.Sprintf(`
		UPDATE site_control SET offers_enabled=true WHERE facility_id=id(1);
		INSERT INTO reserve_permission(facility_id,id,case_id,version,decision,respondent_ref,authority_ref,channel,verified_channel_ref,captured_by_staff_id)
		VALUES (id(1),id(280),id(41),1,'opted_in','patient','reviewed','phone','verified-channel',id(10));
		INSERT INTO booking_endpoint(facility_id,id,source_observation_id,verifier_staff_id,
		    disposition,session_id,room_id,slot,case_id,booking_id,booking_observation_id)
		SELECT facility_id,fixture.id(281),source_observation_id,id(12),'booked',session_id,room_id,slot,case_id,booking_id,booking_observation.id
		FROM booking_observation WHERE (facility_id,booking_observation.id)=(id(1),id(71));
		INSERT INTO eligibility_decision(facility_id,id,case_id,opening_id,policy_id,permission_id,gate,evaluated_by_staff_id,reason_code)
		VALUES (id(1),id(282),id(41),'%s',id(20),id(280),'offer',id(10),'synthetic fixture');
		INSERT INTO eligibility_evidence(facility_id,decision_id,case_id,evidence_id)
		VALUES (id(1),id(282),id(41),id(91));
		INSERT INTO offer(facility_id,id,case_id,person_id,opening_id,eligibility_id,origin_endpoint_id,destination_endpoint_id,clerk_staff_id,expires_at)
		SELECT facility_id,fixture.id(283),id(41),id(31),opening.id,id(282),id(281),destination_endpoint_id,id(10),
		    clock_timestamp()+interval '15 minutes' FROM opening WHERE (facility_id,opening.id)=(id(1),'%s');
	`, opening["openingId"], opening["openingId"]))
	withdrawalPath := path + "/withdrawals"
	withdrawalBody := `{"reason":"emergency took the room"}`
	call("POST", withdrawalPath, withdrawalBody, "no-version", "", leadCookie, leadCSRF, 428)
	call("POST", withdrawalPath, withdrawalBody, "stale-opening", "", leadCookie, leadCSRF, 412, `"2"`)
	call("POST", withdrawalPath, withdrawalBody, "denied-withdrawal", "", clerkCookie, clerkCSRF, 403, `"1"`)
	withdrawn := call("POST", withdrawalPath, withdrawalBody, "withdraw-opening", "", leadCookie, leadCSRF, 201, `"1"`)
	receipt := call("GET", "/command-receipt", "", "withdraw-opening", "withdraw_opening", leadCookie, leadCSRF, 200)
	if withdrawn["state"] != "withdrawn" || withdrawn["version"] != float64(2) ||
		withdrawn["offersClosed"] != float64(1) || withdrawn["commandId"] != receipt["commandId"] {
		t.Fatalf("opening withdrawal: %v %v", withdrawn, receipt)
	}
	var offerState, originalBooking string
	var activeClaims int
	err = admin.QueryRowContext(t.Context(), `SELECT
		(SELECT state FROM casebaton.offer WHERE id=fixture.id(283)),
		(SELECT current_observation_id FROM casebaton.booking WHERE id=fixture.id(61)),
		(SELECT count(*) FROM casebaton.offer_person_claim WHERE released_at IS NULL)
		  + (SELECT count(*) FROM casebaton.offer_resource_claim WHERE released_at IS NULL)
	`).Scan(&offerState, &originalBooking, &activeClaims)
	if err != nil || offerState != "withdrawn" || originalBooking != fundingTestID(71) || activeClaims != 0 {
		t.Fatalf("offer closure: %s booking %s active claims %d %v", offerState, originalBooking, activeClaims, err)
	}

	// Simulate staffing returning, then an accepted offer that the booker has already submitted.
	replacement := call("POST", "/openings", openingBody, "replacement-opening", "", leadCookie, leadCSRF, 201)
	fundingTestExec(t, admin, fmt.Sprintf(`
		UPDATE site_control SET booking_mode='staff_mediated',booking_enabled=true WHERE facility_id=id(1);
		INSERT INTO eligibility_decision(facility_id,id,case_id,opening_id,policy_id,permission_id,gate,evaluated_by_staff_id,reason_code)
		VALUES (id(1),id(290),id(41),'%[1]s',id(20),id(280),'offer',id(12),'synthetic fixture');
		INSERT INTO eligibility_evidence(facility_id,decision_id,case_id,evidence_id) VALUES (id(1),id(290),id(41),id(91));
		INSERT INTO offer(facility_id,id,case_id,person_id,opening_id,eligibility_id,origin_endpoint_id,destination_endpoint_id,clerk_staff_id,expires_at)
		SELECT facility_id,fixture.id(292),id(41),id(31),opening.id,id(290),id(281),destination_endpoint_id,id(10),
		    clock_timestamp()+interval '15 minutes' FROM opening WHERE (facility_id,opening.id)=(id(1),'%[1]s');
		INSERT INTO offer_response(facility_id,id,offer_id,decision,respondent_ref,authority_ref,witnessed_by_staff_id)
		VALUES (id(1),id(293),id(292),'accepted','patient','reviewed',id(10));
		UPDATE offer SET state='accepted',version=2,response_id=id(293) WHERE (facility_id,offer.id)=(id(1),id(292));
		INSERT INTO booking_move(facility_id,id,offer_id,case_id,operation_key,reconciliation_owner_staff_id)
		VALUES (id(1),id(294),id(292),id(41),id(295),id(12));
		INSERT INTO booking_endpoint(facility_id,id,source_observation_id,verifier_staff_id,disposition,
		    session_id,room_id,slot,case_id,booking_id,booking_observation_id)
		SELECT e.facility_id,fixture.id(ref),e.source_observation_id,id(12),e.disposition,e.session_id,
		       e.room_id,e.slot,e.case_id,e.booking_id,e.booking_observation_id
		FROM opening o JOIN booking_endpoint e ON e.facility_id=o.facility_id AND e.id IN (o.destination_endpoint_id,fixture.id(281))
		CROSS JOIN LATERAL (SELECT CASE e.disposition WHEN 'vacant' THEN 296 ELSE 297 END AS ref) n
		WHERE (o.facility_id,o.id)=(id(1),'%[1]s');
		INSERT INTO eligibility_decision(facility_id,id,case_id,opening_id,policy_id,permission_id,gate,evaluated_by_staff_id,reason_code)
		VALUES (id(1),id(291),id(41),'%[1]s',id(20),id(280),'submit',id(12),'synthetic fixture');
		INSERT INTO eligibility_evidence(facility_id,decision_id,case_id,evidence_id) VALUES (id(1),id(291),id(41),id(91));
		UPDATE booking_move SET state='submitted',version=2,executor_staff_id=id(12),execution_mode='staff',
		    submission_eligibility_id=id(291),expected_origin_endpoint_id=id(297),expected_destination_endpoint_id=id(296)
		WHERE (facility_id,booking_move.id)=(id(1),id(294));
		INSERT INTO move_attempt(facility_id,id,move_id,operation_key,executor_staff_id)
		VALUES (id(1),id(298),id(294),id(295),id(12));
	`, replacement["openingId"]))
	pending := call("POST", "/openings/"+replacement["openingId"].(string)+"/withdrawals", withdrawalBody,
		"withdraw-after-submit", "", leadCookie, leadCSRF, 201, `"1"`)
	if pending["offersClosed"] != float64(0) || pending["movesToReview"] != float64(1) {
		t.Fatalf("the submitted move needs reconciliation: %v", pending)
	}
	var moveState string
	err = admin.QueryRowContext(t.Context(), `SELECT
		(SELECT state FROM casebaton.booking_move WHERE id=fixture.id(294)),
		(SELECT count(*) FROM casebaton.offer_resource_claim WHERE offer_id=fixture.id(292) AND released_at IS NULL)
	`).Scan(&moveState, &activeClaims)
	if err != nil || moveState != "submitted" || activeClaims != 4 {
		t.Fatalf("the withdrawal released an uncertain move: %s %d %v", moveState, activeClaims, err)
	}
	call("POST", "/openings", openingBody, "reuse-claimed-interval", "", leadCookie, leadCSRF, 409)
	fundingTestExec(t, admin, `
		UPDATE staff_grant SET revoked_at=clock_timestamp(),revoked_by=id(13)
		WHERE capability='approve_opening';
	`)
	call("GET", "/command-receipt", "", first.key, "approve_opening", leadCookie, leadCSRF, 403)
}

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
		FROM unnest(ARRAY['record_release_follow_up','approve_opening']) capability;
	`)
	handler := Handler(runtime, LocalSite{
		FacilityID: fundingTestID(1), FacilityCode: "F1",
		Accounts: map[string]string{"booker": "local-test", "clerk": "local-test"},
	}, fstest.MapFS{})
	signIn := func(name string) (*http.Cookie, string) {
		t.Helper()
		login := httptest.NewRequest("POST", "http://localhost/v1/login",
			strings.NewReader(fmt.Sprintf(`{"username":%q,"password":"local-test"}`, name)))
		login.Header.Set("Content-Type", "application/json")
		reply := httptest.NewRecorder()
		handler.ServeHTTP(reply, login)
		if reply.Code != 200 || len(reply.Result().Cookies()) != 1 {
			t.Fatalf("sign in as %s: %d", name, reply.Code)
		}
		cookie := reply.Result().Cookies()[0]
		return cookie, csrfToken(cookie.Value)
	}
	leadCookie, leadCSRF := signIn("booker")
	clerkCookie, clerkCSRF := signIn("clerk")
	call := func(method, path, body, key, operation string, cookie *http.Cookie, token string, status int) map[string]any {
		t.Helper()
		request := httptest.NewRequest(method, "http://localhost/v1/facilities/F1"+path, strings.NewReader(body))
		request.Header.Set("Content-Type", "application/json")
		request.Header.Set("X-CSRF-Token", token)
		request.Header.Set("Idempotency-Key", key)
		request.Header.Set("Command-Operation", operation)
		request.AddCookie(cookie)
		response := httptest.NewRecorder()
		handler.ServeHTTP(response, request)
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
			response := httptest.NewRecorder()
			handler.ServeHTTP(response, request)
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
	fundingTestExec(t, admin, `
		UPDATE staff_grant SET revoked_at=clock_timestamp(),revoked_by=id(13)
		WHERE capability='approve_opening';
	`)
	call("GET", "/command-receipt", "", first.key, "approve_opening", leadCookie, leadCSRF, 403)
}

package staff

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"testing/fstest"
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
	var tasks, openings int
	err := admin.QueryRowContext(t.Context(), `SELECT
		(SELECT count(*) FROM casebaton.work_task WHERE requirement_kind='displacement_follow_up'),
		(SELECT count(*) FROM casebaton.opening)`).Scan(&tasks, &openings)
	if err != nil || tasks != 1 || openings != 0 {
		t.Fatalf("a release must create one follow-up and no opening: %d %d %v", tasks, openings, err)
	}

}

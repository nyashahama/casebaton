package staff

import (
	"encoding/json"
	"net/http/httptest"
	"strings"
	"testing"
	"testing/fstest"
)

func TestReservePermissionWorkflow(t *testing.T) {
	admin, runtime := fundingTestDatabase(t)
	fundingTestExec(t, admin, `
		INSERT INTO staff_grant (facility_id,staff_id,capability,role_code,scope_kind,granted_by,valid_from)
		VALUES (id(1),id(10),'record_reserve_permission','clerk','facility',id(13),now());
	`)
	handler := Handler(runtime, LocalSite{FacilityID: fundingTestID(1), FacilityCode: "F1",
		Accounts: map[string]string{"clerk": "local-only"}}, fstest.MapFS{})
	login := httptest.NewRequest("POST", "http://localhost/v1/login",
		strings.NewReader(`{"username":"clerk","password":"local-only"}`))
	login.Header.Set("Content-Type", "application/json")
	auth := httptest.NewRecorder()
	handler.ServeHTTP(auth, login)
	if auth.Code != 200 || len(auth.Result().Cookies()) != 1 {
		t.Fatalf("sign in: %d", auth.Code)
	}
	cookie := auth.Result().Cookies()[0]
	path := "/cases/" + fundingTestID(40) + "/reserve-permissions"
	send := func(method, url, body, key, match string) *httptest.ResponseRecorder {
		req := httptest.NewRequest(method, "http://localhost/v1/facilities/F1"+url, strings.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("X-CSRF-Token", csrfToken(cookie.Value))
		req.Header.Set("Idempotency-Key", key)
		req.Header.Set("Command-Operation", "record_reserve_permission")
		if match != "" {
			req.Header.Set("If-Match", match)
		}
		req.AddCookie(cookie)
		response := httptest.NewRecorder()
		handler.ServeHTTP(response, req)
		return response
	}
	call := func(method, url, body, key, match string, status int) (map[string]any, string) {
		t.Helper()
		response := send(method, url, body, key, match)
		if response.Code != status {
			t.Fatalf("%s %s: got %d, want %d. %s", method, url, response.Code, status, response.Body)
		}
		var bodyJSON map[string]any
		if err := json.Unmarshal(response.Body.Bytes(), &bodyJSON); err != nil {
			t.Fatal(err)
		}
		return bodyJSON, response.Header().Get("ETag")
	}

	first, version := call("GET", path, "", "", "", 200)
	if first["decision"] != "not_recorded" || version == "" {
		t.Fatalf("initial permission: %v %s", first, version)
	}
	optIn := `{"decision":"opted_in","respondentRef":"patient-verified","authorityRef":"review-7","channel":"phone",
		"verifiedChannelRef":"hospital-phone-checked","preferredFrom":"2027-01-11","preferredThrough":"2027-02-11"}`
	call("POST", path, optIn, "no-version", "", 428)
	call("POST", path, strings.Replace(optIn, "hospital-phone-checked", "", 1), "no-channel", version, 422)
	// A retry can arrive while the consent form's first save is still committing.
	responses := make(chan *httptest.ResponseRecorder, 2)
	start := make(chan struct{})
	for range 2 {
		go func() {
			<-start
			responses <- send("POST", path, optIn, "opt-in", version)
		}()
	}
	close(start)
	original, retry := <-responses, <-responses
	if original.Code != 201 || retry.Code != 201 {
		t.Fatalf("simultaneous opt-in retries: %d %s and %d %s", original.Code, original.Body, retry.Code, retry.Body)
	}
	var saved map[string]any
	if err := json.Unmarshal(original.Body.Bytes(), &saved); err != nil {
		t.Fatal(err)
	}
	var retryBody map[string]any
	if err := json.Unmarshal(retry.Body.Bytes(), &retryBody); err != nil || saved["commandId"] != retryBody["commandId"] {
		t.Fatalf("simultaneous opt-in retry returned a different receipt: %v %v", retryBody, err)
	}
	read, current := call("GET", path, "", "", "", 200)
	if saved["decision"] != "opted_in" || read["permissionId"] != saved["permissionId"] ||
		saved["permissionVersion"] != float64(1) || version == current || read["verifiedChannelRef"] != nil {
		t.Fatalf("recorded permission: %v %v", saved, read)
	}
	withdraw := `{"decision":"withdrawn","respondentRef":"patient-verified","authorityRef":"review-8"}`
	call("POST", path, withdraw, "stale", version, 412)
	removed, _ := call("POST", path, withdraw, "withdraw", current, 201)
	if removed["decision"] != "withdrawn" || removed["permissionVersion"] != float64(2) {
		t.Fatalf("withdrawal: %v", removed)
	}
	replayed, _ := call("POST", path, optIn, "opt-in", version, 201)
	if replayed["commandId"] != saved["commandId"] {
		t.Fatalf("replay replaced a newer permission: %v", replayed)
	}
	receipt, _ := call("GET", "/command-receipt", "", "withdraw", "", 200)
	facts, _ := call("GET", path, "", "", "", 200)
	if receipt["commandId"] != removed["commandId"] || facts["decision"] != "withdrawn" {
		t.Fatalf("receipt or current choice is wrong: %v %v", receipt, facts)
	}
	var count int
	var originalBooking string
	err := admin.QueryRowContext(t.Context(), `SELECT (SELECT count(*) FROM casebaton.reserve_permission),
		(SELECT current_observation_id FROM casebaton.booking WHERE id=fixture.id(60))`).Scan(&count, &originalBooking)
	if err != nil || count != 2 || originalBooking != fundingTestID(70) {
		t.Fatalf("permission history or original booking changed unexpectedly: %d %s %v", count, originalBooking, err)
	}
	fundingTestExec(t, admin, `UPDATE staff_grant SET revoked_at=clock_timestamp(),revoked_by=id(13)
		WHERE capability='view_case' AND staff_id=id(10);`)
	call("GET", "/command-receipt", "", "withdraw", "", 404)
	fundingTestExec(t, admin, `UPDATE staff_grant SET revoked_at=clock_timestamp(),revoked_by=id(13)
		WHERE capability='record_reserve_permission';`)
	call("GET", "/command-receipt", "", "withdraw", "", 403)
}

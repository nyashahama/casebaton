package staff

import (
	"fmt"
	"net/url"
	"testing"
	"time"
)

func TestOpeningOperationalQueuesHandOffBetweenSignedInStaff(t *testing.T) {
	admin, runtime := fundingTestDatabase(t)
	seedOfferCandidate(t, admin)
	fundingTestExec(t, admin, `
		INSERT INTO staff_grant (facility_id,staff_id,capability,role_code,scope_kind,granted_by,valid_from)
		SELECT id(1),id(actor),cap,'fixture_operations','facility',id(13),now()
		FROM (VALUES (13,'record_offer_response'),(12,'submit_booking_move')) g(actor,cap);
		INSERT INTO booking_endpoint (facility_id,id,source_observation_id,verifier_staff_id,disposition,session_id,room_id,slot)
		SELECT facility_id,id(810),id(84),id(12),'vacant',id,room_id,
		       tstzrange(lower(slot)+interval '1 hour',lower(slot)+interval '2 hours','[)')
		FROM theatre_session WHERE id=id(51);
		INSERT INTO capacity_release (facility_id,id,endpoint_id,source_observation_id,released_by_staff_id,reason_code)
		VALUES (id(1),id(811),id(810),id(84),id(12),'vacant');
		INSERT INTO opening (facility_id,id,release_id,destination_endpoint_id,approved_by_staff_id,usable_until,resource_check_ref)
		VALUES (id(1),id(812),id(811),id(810),id(12),slot_start(2)-interval '1 hour','checked resources');
		UPDATE site_control SET booking_mode='staff_mediated',booking_enabled=true WHERE facility_id=id(1);
	`)
	clerk := openingTestCall(t, runtime, "clerk")
	respond := openingTestCall(t, runtime, "supervisor")
	booker := openingTestCall(t, runtime, "booker")
	items := func(page map[string]any) []any { return page["items"].([]any) }
	openings := clerk("GET", "/openings?limit=1", "", "", "", 200)
	if len(items(openings)) != 1 || openings["nextCursor"] == nil {
		t.Fatalf("first opening page: %v", openings)
	}
	opening := items(openings)[0].(map[string]any)
	after := clerk("GET", "/openings?limit=1&cursor="+url.QueryEscape(openings["nextCursor"].(string)), "", "", "", 200)
	if len(items(after)) != 1 || items(after)[0].(map[string]any)["openingId"] == opening["openingId"] || after["nextCursor"] != nil {
		t.Fatalf("opening pagination repeated or skipped a row: %v %v", openings, after)
	}
	clerk("GET", "/openings?limit=0", "", "", "", 400)
	clerk("GET", "/openings?cursor=bogus", "", "", "", 400)
	openingPath := "/openings/" + opening["openingId"].(string)
	candidates := clerk("GET", openingPath+"/candidates", "", "", "", 200)
	if candidates["offerWindowMinutes"] != float64(30) || candidates["requiredChecks"] == nil {
		t.Errorf("the screen needs the active offer policy: %v", candidates)
	}
	candidate := items(candidates)[0].(map[string]any)
	offerBody := fmt.Sprintf(`{"caseId":%q,"caseVersion":%.0f,"policyId":%q,"permissionVersion":%.0f,
		"originObservationId":%q,"destinationObservationId":%q}`, candidate["caseId"], candidate["caseVersion"], candidates["policyId"],
		candidate["permissionVersion"], candidate["originObservationId"], candidates["destinationObservationId"])
	clerk("POST", openingPath+"/offers", offerBody, fmt.Sprintf(`"%.0f"`, candidates["openingVersion"]), "create", 201)

	if rows := items(respond("GET", "/offers?limit=1", "", "", "", 200)); len(rows) != 0 {
		t.Fatalf("offer from an inaccessible case entered the response queue: %v", rows)
	}
	fundingTestExec(t, admin, `
		INSERT INTO staff_grant (facility_id,staff_id,capability,role_code,scope_kind,case_id,granted_by,valid_from)
		VALUES (id(1),id(13),'view_case','fixture_operations','case',id(41),id(12),now());
		INSERT INTO case_assignment (facility_id,case_id,staff_id,duty,assigned_by)
		VALUES (id(1),id(41),id(13),'offer_response',id(12));
	`)
	offer := items(respond("GET", "/offers", "", "", "", 200))[0].(map[string]any)
	offerPath := "/offers/" + offer["offerId"].(string)
	offerDetail := respond("GET", offerPath, "", "", "", 200)
	respond("POST", offerPath+"/responses", syntheticAcceptance, fmt.Sprintf(`"%.0f"`, offerDetail["version"]), "accept", 201)
	if rows := items(respond("GET", "/offers", "", "", "", 200)); len(rows) != 0 {
		t.Fatalf("accepted offer still in queue: %v", rows)
	}
	// The recorded response belongs to the offer. It carries no private move details.
	for _, query := range []string{"state=handoff", "state=history&openingId=" + opening["openingId"].(string)} {
		receipts := items(respond("GET", "/offers?"+query, "", "", "", 200))
		if len(receipts) != 1 {
			t.Fatalf("accepted offer receipt for %s: %v", query, receipts)
		}
		receipt := receipts[0].(map[string]any)
		if receipt["state"] != "accepted" || receipt["respondedAt"] == nil || receipt["offerId"] != offer["offerId"] ||
			receipt["moveId"] != nil || receipt["respondentRef"] != nil || receipt["authorityRef"] != nil {
			t.Errorf("unexpected response fields: %v", receipt)
		}
	}
	respond("GET", "/offers?state=history", "", "", "", 400)
	respond("GET", "/offers?state=invalid", "", "", "", 400)
	fundingTestExec(t, admin, "UPDATE case_assignment SET ended_at=clock_timestamp() WHERE staff_id=id(13) AND duty='offer_response'")
	if rows := items(respond("GET", "/offers?state=handoff", "", "", "", 200)); len(rows) != 0 {
		t.Errorf("ended case assignment still saw an offer handoff: %v", rows)
	}
	respond("GET", "/moves", "", "", "", 403)
	moves := items(booker("GET", "/moves", "", "", "", 200))
	if len(moves) != 1 {
		t.Fatalf("booker cannot find the prepared move: %v", moves)
	}
	move := moves[0].(map[string]any)
	if move["work"] != "booking" || move["state"] != "prepared" || move["operationKey"] != nil || move["bookingObservations"] != nil {
		t.Fatalf("prepared move summary: %v", move)
	}
	origin, _ := move["origin"].(map[string]any)
	destination, _ := move["destination"].(map[string]any)
	if origin["sessionRef"] != "S13" || origin["start"] == nil || destination["sessionRef"] == nil || destination["start"] == nil ||
		move["ownerStaffId"] == nil || move["instructionVerificationRequired"] != false {
		t.Errorf("booking queue should show prior places and the current owner: %v", move)
	}
	path := "/moves/" + move["moveId"].(string)
	detail := booker("GET", path, "", "", "", 200)
	booker("POST", path+"/submit", moveChecks(t, admin), fmt.Sprintf(`"%.0f"`, detail["version"]), "submit", 201)
}

func TestOpeningOperationalQueueFindsUnsettledPatientContact(t *testing.T) {
	admin, runtime := fundingTestDatabase(t)
	contactPath := patientContactPath(t, admin, runtime)
	confirmContactMove(t, admin, runtime, contactPath)
	site := patientContactJournalSite(t, patientContactJournalDir(t))
	clerk := staffTestRequestForSite(t, runtime, "clerk", site)
	list := func() []any {
		return patientContactTestResult(t, clerk("GET", "/moves", "", "", "", ""), 200)["items"].([]any)
	}
	items := list()
	if len(items) != 1 {
		t.Fatalf("contact staff cannot find the confirmed move: %v", items)
	}
	move := items[0].(map[string]any)
	path := "/moves/" + move["moveId"].(string) + "/patient-contact"
	if path != contactPath || move["work"] != "patient_contact" || move["state"] != "confirmed" ||
		move["instruction"] != nil || move["operationKey"] != nil || move["bookingObservations"] != nil ||
		move["origin"] != nil || move["destination"] != nil || move["instructionVerificationRequired"] != nil || move["nextReviewAt"] != nil {
		t.Fatalf("contact summary: %v", move)
	}
	view := patientContactTestResult(t, clerk("GET", path, "", "", "", ""), 200)
	version := fmt.Sprintf(`"%.0f"`, view["version"])
	first := patientContactTestResult(t, clerk("POST", path, patientContactBody(), version, "authorised", ""), 201)
	attempts := path + "/" + first["attemptId"].(string) + "/outcomes"
	ambiguous := patientContactTestResult(t, clerk("POST", attempts, `{"outcome":"ambiguous","resultRef":"needs-readback"}`, version, "ambiguous", ""), 201)
	rows := list()
	if len(rows) != 1 {
		t.Fatalf("expected one pending callback: %v", rows)
	}
	// PostgreSQL and Go can encode the same UTC offset as +00:00 and Z.
	callbackTime := func(record map[string]any) time.Time {
		t.Helper()
		raw, _ := record["nextReviewAt"].(string)
		due, err := time.Parse(time.RFC3339Nano, raw)
		if err != nil {
			t.Fatalf("missing or invalid callback time: %v", err)
		}
		return due
	}
	if got, want := callbackTime(rows[0].(map[string]any)), callbackTime(ambiguous); !got.Equal(want) {
		t.Errorf("callback time for attempt owner = %v, want %v", got, want)
	}
	booker := openingTestCall(t, runtime, "booker")
	if rows := booker("GET", "/moves", "", "", "", 200)["items"].([]any); len(rows) != 1 || rows[0].(map[string]any)["nextReviewAt"] != nil {
		t.Errorf("other contact staff should receive no callback time for this attempt: %v", rows)
	}
	patientContactTestResult(t, clerk("POST", attempts, `{"outcome":"delivered","resultRef":"verified-readback"}`, version, "delivered", ""), 201)
	if rows := list(); len(rows) != 0 {
		t.Fatalf("settled contact remained in the queue: %v", rows)
	}
	history := booker("GET", "/moves?state=closed", "", "", "", 200)["items"].([]any)
	if len(history) != 1 || history[0].(map[string]any)["moveId"] != move["moveId"] {
		t.Fatalf("confirmed move missing from booking history after contact settled: %v", history)
	}
	patientContactTestResult(t, clerk("GET", "/moves?state=closed", "", "", "", ""), 403)

}

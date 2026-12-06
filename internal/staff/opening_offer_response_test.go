package staff

import (
	"database/sql"
	"encoding/json"
	"fmt"
	"testing"
)

const syntheticAcceptance = `{"decision":"accepted","respondentRef":"patient-confirmed","authorityRef":"identity-check"}`
const syntheticDecline = `{"decision":"declined","respondentRef":"patient-confirmed","authorityRef":"identity-check"}`

func openTestOffer(t *testing.T, admin, runtime *sql.DB) (string, string) {
	t.Helper()
	seedOfferCandidate(t, admin)
	fundingTestExec(t, admin, `
		INSERT INTO staff_grant (facility_id,staff_id,capability,role_code,scope_kind,granted_by,valid_from)
		SELECT id(1),id(10),capability,'theatre_clerk','facility',id(13),now()
		FROM (VALUES ('record_offer_response'),('record_reserve_permission')) g(capability);
	`)
	path, body, version := offerTestInput(t, runtime)
	offer := openingTestCall(t, runtime, "clerk")("POST", path, body, version, "make-offer", 201)
	id := offer["offerId"].(string)
	return "/offers/" + id, id
}

func TestOpeningOfferAcceptsWithSameClaims(t *testing.T) {
	admin, runtime := fundingTestDatabase(t)
	path, id := openTestOffer(t, admin, runtime)
	clerk := openingTestCall(t, runtime, "clerk")
	open := staffTestRequest(t, runtime, "clerk")("GET", path, "", "", "", "")
	if open.Code != 200 || open.Header().Get("ETag") != `"1"` {
		t.Fatalf("read open offer: %d %s %s", open.Code, open.Header(), open.Body)
	}
	path += "/responses"
	openingTestCall(t, runtime, "booker")("POST", path, syntheticAcceptance, `"1"`, "no-role", 403)
	clerk("POST", path, syntheticAcceptance, "", "missing-version", 428)
	clerk("POST", path, syntheticAcceptance, `"2"`, "stale-version", 412)
	accepted := clerk("POST", path, syntheticAcceptance, `"1"`, "accept", 201)
	retry := clerk("POST", path, syntheticAcceptance, `"1"`, "accept", 201)
	clerk("POST", path, syntheticDecline, `"1"`, "accept", 409)
	recovered := staffTestRequest(t, runtime, "clerk")("GET", "/command-receipt", "", "", "accept", "record_offer_response")
	var receipt map[string]any
	if err := json.Unmarshal(recovered.Body.Bytes(), &receipt); err != nil {
		t.Fatal(err)
	}
	if accepted["state"] != "accepted" || accepted["version"] != float64(2) || accepted["moveId"] == nil ||
		accepted["moveId"] != retry["moveId"] || recovered.Code != 200 || receipt["commandId"] != accepted["commandId"] {
		t.Fatalf("acceptance and recovery: %v %v %v", accepted, retry, receipt)
	}
	assertOfferOutcome(t, admin, id, "accepted", 4, 1, 1, 1)
}

func TestOpeningOfferDeclinesAndReleases(t *testing.T) {
	admin, runtime := fundingTestDatabase(t)
	path, id := openTestOffer(t, admin, runtime)
	declined := openingTestCall(t, runtime, "clerk")("POST", path+"/responses", syntheticDecline, `"1"`, "decline", 201)
	if declined["state"] != "declined" || declined["version"] != float64(2) || declined["moveId"] != nil {
		t.Fatalf("decline: %v", declined)
	}
	assertOfferOutcome(t, admin, id, "declined", 0, 0, 1, 0)
}

func TestOpeningOfferRechecksPermissionBeforeAccepting(t *testing.T) {
	admin, runtime := fundingTestDatabase(t)
	path, id := openTestOffer(t, admin, runtime)
	clerk := openingTestCall(t, runtime, "clerk")
	clerk("POST", "/cases/"+fundingTestID(41)+"/reserve-permissions",
		`{"decision":"withdrawn","respondentRef":"patient-confirmed","authorityRef":"identity-check"}`,
		caseVersionHeader(t, admin), "withdraw-opt-in", 201)
	rejected := clerk("POST", path+"/responses", syntheticAcceptance, `"1"`, "withdrawn", 409)
	if rejected["code"] != "offer_no_longer_eligible" {
		t.Fatalf("acceptance with withdrawn opt-in: %v", rejected)
	}
	assertOfferOutcome(t, admin, id, "open", 4, 1, 0, 0)
}

func caseVersionHeader(t *testing.T, admin *sql.DB) string {
	t.Helper()
	var version int64
	if err := admin.QueryRowContext(t.Context(), "SELECT version FROM casebaton.operative_case WHERE id=fixture.id(41)").Scan(&version); err != nil {
		t.Fatal(err)
	}
	return fmt.Sprintf(`"%d"`, version)
}

// All terminal branches preserve the original booking and create no hospital attempt.
func assertOfferOutcome(t *testing.T, admin *sql.DB, id, wantState string, wantResources, wantPeople, wantResponses, wantMoves int) {
	t.Helper()
	var state, booking string
	var people, resources, responses, moves, attempts int
	err := admin.QueryRowContext(t.Context(), `SELECT
		(SELECT state FROM casebaton.offer WHERE id=$1),
		(SELECT count(*) FROM casebaton.offer_person_claim WHERE offer_id=$1 AND released_at IS NULL),
		(SELECT count(*) FROM casebaton.offer_resource_claim WHERE offer_id=$1 AND released_at IS NULL),
		(SELECT count(*) FROM casebaton.offer_response WHERE offer_id=$1),
		(SELECT count(*) FROM casebaton.booking_move WHERE offer_id=$1 AND state='prepared'),
		(SELECT count(*) FROM casebaton.move_attempt),
		(SELECT current_observation_id FROM casebaton.booking WHERE id=fixture.id(61))
	`, id).Scan(&state, &people, &resources, &responses, &moves, &attempts, &booking)
	if err != nil || state != wantState || people != wantPeople || resources != wantResources ||
		responses != wantResponses || moves != wantMoves || attempts != 0 || booking != fundingTestID(71) {
		t.Fatalf("offer %s, people/resources/responses/prepared/attempts %d/%d/%d/%d/%d, booking %s: %v",
			state, people, resources, responses, moves, attempts, booking, err)
	}
}

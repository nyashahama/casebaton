package staff

import (
	"database/sql"
	"encoding/json"
	"testing"
	"time"
)

func preparedMove(t *testing.T, admin, runtime *sql.DB) string {
	t.Helper()
	offer, _ := openTestOffer(t, admin, runtime)
	accepted := openingTestCall(t, runtime, "clerk")("POST", offer+"/responses", syntheticAcceptance, "\"1\"", "accept-for-move", 201)
	fundingTestExec(t, admin, `
		INSERT INTO staff_grant (facility_id,staff_id,capability,role_code,scope_kind,granted_by,valid_from)
		VALUES (id(1),id(12),'submit_booking_move','hospital_booker','facility',id(13),now());
	`)
	return "/moves/" + accepted["moveId"].(string)
}

func moveChecks(t *testing.T, admin *sql.DB) string {
	t.Helper()
	var observed time.Time
	if err := admin.QueryRowContext(t.Context(), "SELECT clock_timestamp()").Scan(&observed); err != nil {
		t.Fatal(err)
	}
	proof := map[string]any{
		"origin":      map[string]any{"reference": "hospital/origin/current", "observedAt": observed},
		"destination": map[string]any{"reference": "hospital/destination/vacant", "observedAt": observed},
	}
	body, err := json.Marshal(proof)
	if err != nil {
		t.Fatal(err)
	}
	return string(body)
}

func TestOpeningMoveSubmissionPinsIntentWithoutHandoff(t *testing.T) {
	admin, runtime := fundingTestDatabase(t)
	path := preparedMove(t, admin, runtime)
	booker := openingTestCall(t, runtime, "booker")
	clerk := openingTestCall(t, runtime, "clerk")
	booker("GET", path, "", "", "", 200)
	body := moveChecks(t, admin)
	clerk("POST", path+"/submit", body, "\"1\"", "no-booker", 403)
	booker("POST", path+"/submit", body, "\"1\"", "site-disabled", 409)
	fundingTestExec(t, admin, "UPDATE site_control SET booking_mode='staff_mediated',booking_enabled=true WHERE facility_id=id(1)")
	booker("POST", path+"/submit", body, "\"2\"", "stale-version", 412)
	past := `{"reference":"old view","observedAt":"2020-01-01T12:00:00Z"}`
	booker("POST", path+"/submit", `{"origin":`+past+`,"destination":`+past+`}`, "\"1\"", "old-checks", 422)
	saved := booker("POST", path+"/submit", body, "\"1\"", "submit", 201)
	retry := booker("POST", path+"/submit", body, "\"1\"", "submit", 201)
	receipt := staffTestRequest(t, runtime, "booker")("GET", "/command-receipt", "", "", "submit", "submit_booking_move")
	if saved["state"] != "submitted" || saved["version"] != float64(2) || saved["operationKey"] == nil ||
		saved["commandId"] != retry["commandId"] || receipt.Code != 200 {
		t.Fatalf("move submission or replay: %v %v %d %s", saved, retry, receipt.Code, receipt.Body)
	}
	var attempts, handoffs, claims, pinned int
	var original string
	err := admin.QueryRowContext(t.Context(), `SELECT
		(SELECT count(*) FROM casebaton.move_attempt WHERE executor_staff_id=fixture.id(12)),
		(SELECT count(*) FROM casebaton.move_handoff),
		(SELECT count(*) FROM casebaton.offer_resource_claim WHERE released_at IS NULL),
		(SELECT count(*) FROM casebaton.eligibility_evidence e
		  JOIN casebaton.booking_move m ON m.submission_eligibility_id=e.decision_id),
		(SELECT current_observation_id FROM casebaton.booking WHERE id=fixture.id(61))
	`).Scan(&attempts, &handoffs, &claims, &pinned, &original)
	if err != nil || attempts != 1 || handoffs != 0 || claims != 4 || pinned != 4 || original != fundingTestID(71) {
		t.Fatalf("attempts/handoffs/claims/proof %d/%d/%d/%d booking %s: %v", attempts, handoffs, claims, pinned, original, err)
	}
}

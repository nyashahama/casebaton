package staff

import (
	"database/sql"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/nyashahama/casebaton/internal/staff/offers"
)

func submittedMoveForReadback(t *testing.T, admin, runtime *sql.DB) string {
	t.Helper()
	path := preparedMove(t, admin, runtime)
	fundingTestExec(t, admin, `
		UPDATE site_control SET booking_mode='staff_mediated',booking_enabled=true WHERE facility_id=id(1);
		INSERT INTO staff_grant (facility_id,staff_id,capability,role_code,scope_kind,granted_by,valid_from)
		VALUES (id(1),id(12),'reconcile_booking_move','hospital_booker','facility',id(13),now());
	`)
	openingTestCall(t, runtime, "booker")("POST", path+"/submit", moveChecks(t, admin), "\"1\"", "submit", 201)
	return path + "/reconciliations"
}

func readbackBody(t *testing.T, admin *sql.DB, outcome, origin, destination string, originID, destinationID int) string {
	t.Helper()
	var observed time.Time
	if err := admin.QueryRowContext(t.Context(), "SELECT clock_timestamp()").Scan(&observed); err != nil {
		t.Fatal(err)
	}
	check := func(disposition string, bookingObservation int) map[string]any {
		value := map[string]any{"disposition": disposition, "reference": "source/check/" + disposition, "observedAt": observed}
		if bookingObservation != 0 {
			value["bookingObservationId"] = fundingTestID(bookingObservation)
		}
		return value
	}
	input := map[string]any{"outcome": outcome, "finalityRef": "hospital/final-decision",
		"origin": check(origin, originID), "destination": check(destination, destinationID)}
	body, err := json.Marshal(input)
	if err != nil {
		t.Fatal(err)
	}
	return string(body)
}

func TestOpeningMoveReadbackKeepsClaimsUntilBothEndsAreKnown(t *testing.T) {
	admin, runtime := fundingTestDatabase(t)
	path := submittedMoveForReadback(t, admin, runtime)
	booker := openingTestCall(t, runtime, "booker")
	// The handoff response is lost before the booker learns whether it was issued.
	fundingTestExec(t, admin, `
		INSERT INTO staff_grant (facility_id,staff_id,capability,role_code,scope_kind,granted_by,valid_from)
		VALUES (id(1),id(12),'issue_booking_instruction','hospital_booker','facility',id(13),now());
	`)
	dir := testBookingJournalDir(t)
	if err := os.WriteFile(filepath.Join(dir, "generation"), []byte("1\n"), 0600); err != nil {
		t.Fatal(err)
	}
	journal, err := offers.OpenBookingJournal(dir)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { journal.Close() })
	site := Site{FacilityID: fundingTestID(1), FacilityCode: "F1", Accounts: map[string]string{"booker": "fixture-only"}, BookingJournal: journal}
	instruct := strings.TrimSuffix(path, "/reconciliations") + "/execution-instructions"
	first := staffTestRequestForSite(t, runtime, "booker", site)("POST", instruct, "{}", "\"2\"", "handoff", "")
	if first.Code != 201 || !strings.Contains(first.Body.String(), `"instructionStatus":"issued"`) {
		t.Fatalf("first handoff: %d %s", first.Code, first.Body)
	}
	second := staffTestRequestForSite(t, runtime, "booker", site)("POST", instruct, "{}", "\"2\"", "handoff", "")
	if second.Code != 201 || !strings.Contains(second.Body.String(), `"instructionStatus":"verify_hospital_record"`) ||
		strings.Contains(second.Body.String(), `"instruction":`) {
		t.Fatalf("handoff recovery: %d %s", second.Code, second.Body)
	}
	openingTestCall(t, runtime, "clerk")("POST", path, `{"outcome":"unknown"}`, "\"2\"", "no-booker", 403)
	booker("POST", path, `{"outcome":"not_applied","finalityRef":"empty search"}`, "\"2\"", "missing-ends", 422)
	unknown := booker("POST", path, `{"outcome":"unknown"}`, "\"2\"", "lost-reply", 201)
	if unknown["state"] != "unknown" || unknown["followUpTaskId"] == nil {
		t.Fatalf("unknown outcome needs a review task: %v", unknown)
	}
	detail := booker("GET", strings.TrimSuffix(path, "/reconciliations"), "", "", "", 200)
	if detail["followUpTaskId"] != unknown["followUpTaskId"] || detail["nextReviewAt"] == nil {
		t.Fatalf("review must be visible after reopening the move: %v", detail)
	}
	t.Run("missing readback remains missing", func(t *testing.T) {
		readback, ok := detail["reconciliation"].(map[string]any)
		if !ok || readback["verifiedAt"] == nil || readback["origin"] != nil || readback["destination"] != nil {
			t.Errorf("unknown readback must not be filled in from the previous booking: %v", detail)
		}
	})
	assertMoveClaims(t, admin, 1, 4)
	body := readbackBody(t, admin, "not_applied", "booked", "vacant", 71, 0)
	booker("POST", path, body, "\"2\"", "stale-version", 412)
	final := booker("POST", path, body, "\"3\"", "not-applied", 201)
	retry := booker("POST", path, body, "\"3\"", "not-applied", 201)
	receipt := staffTestRequest(t, runtime, "booker")("GET", "/command-receipt", "", "", "not-applied", "reconcile_booking_move")
	if final["state"] != "not_applied" || final["reconciliationId"] == nil || final["commandId"] != retry["commandId"] || receipt.Code != 200 {
		t.Fatalf("terminal reconciliation and recovery: %v %v %d", final, retry, receipt.Code)
	}
	assertMoveClaims(t, admin, 0, 0)
	var booking, taskState string
	err = admin.QueryRowContext(t.Context(), `
		SELECT b.current_observation_id,t.state FROM casebaton.booking b
		CROSS JOIN casebaton.work_task t WHERE b.id=fixture.id(61) AND t.id=$1
	`, unknown["followUpTaskId"]).Scan(&booking, &taskState)
	if err != nil || booking != fundingTestID(71) || taskState != "resolved" {
		t.Fatalf("booking %s follow-up %s: %v", booking, taskState, err)
	}
}

func TestOpeningMoveConfirmationUsesThePublishedBookings(t *testing.T) {
	admin, runtime := fundingTestDatabase(t)
	path := submittedMoveForReadback(t, admin, runtime)
	booker := openingTestCall(t, runtime, "booker")
	bad := readbackBody(t, admin, "confirmed", "released", "booked", 71, 71)
	booker("POST", path, bad, "\"2\"", "contradictory-projection", 422)
	assertMoveClaims(t, admin, 1, 4)
	publishMoveDestination(t, admin, 50)
	detail := booker("GET", strings.TrimSuffix(path, "/reconciliations"), "", "", "", 200)
	rows, ok := detail["bookingObservations"].([]any)
	if !ok || len(rows) != 2 || !strings.Contains(fmt.Sprint(rows), fundingTestID(862)) ||
		!strings.Contains(fmt.Sprint(rows), fundingTestID(863)) {
		t.Fatalf("booker needs both published observations from the move: %v", detail)
	}
	body := readbackBody(t, admin, "confirmed", "released", "booked", 862, 863)
	result := booker("POST", path, body, "\"2\"", "confirmed", 201)
	if result["state"] != "confirmed" {
		t.Fatalf("confirmation: %v", result)
	}
	detail = booker("GET", strings.TrimSuffix(path, "/reconciliations"), "", "", "", 200)
	readback, ok := detail["reconciliation"].(map[string]any)
	if !ok || readback["verifiedAt"] == nil {
		t.Fatalf("reopened move must show when the readback was saved: %v", detail)
	}
	for _, end := range []struct{ name, before, after string }{
		{"origin", "booked", "released"},
		{"destination", "vacant", "booked"},
	} {
		prior, _ := detail[end.name].(map[string]any)
		current, _ := readback[end.name].(map[string]any)
		if prior["disposition"] != end.before || prior["observedAt"] == nil ||
			current["disposition"] != end.after || current["observedAt"] == nil ||
			prior["observedAt"] == current["observedAt"] {
			t.Errorf("expected separate prior and current hospital evidence for %s: %v / %v", end.name, prior, current)
		}
	}
	assertMoveClaims(t, admin, 0, 0)
	var openingState string
	err := admin.QueryRowContext(t.Context(), "SELECT state FROM casebaton.opening WHERE id=fixture.id(805)").Scan(&openingState)
	if err != nil || openingState != "filled" {
		t.Fatalf("confirmed destination must close the opening: %s %v", openingState, err)
	}
}

// Publish two authoritative observations as the list importer would.
func publishMoveDestination(t *testing.T, admin *sql.DB, session int) {
	t.Helper()
	fundingTestExec(t, admin, fmt.Sprintf(`
		INSERT INTO source_observation (facility_id,id,epoch_id,observation_kind,source_locator,observed_at,observed_by)
		VALUES (id(1),id(860),id(23),'manual','source/confirmed',clock_timestamp(),id(12));
		INSERT INTO booking (facility_id,id,case_id) VALUES (id(1),id(861),id(41));
		INSERT INTO booking_observation (facility_id,id,booking_id,case_id,session_id,source_observation_id,room_id,
		    surgeon_id,slot,listed_procedure,listed_side,disposition)
		SELECT facility_id,fixture.id(862),booking_id,case_id,session_id,fixture.id(860),room_id,
		       surgeon_id,slot,listed_procedure,listed_side,'cancelled' FROM booking_observation b WHERE b.id=id(71)
		UNION ALL
		SELECT facility_id,fixture.id(863),fixture.id(861),fixture.id(41),id,fixture.id(860),room_id,
		       surgeon_id,tstzrange(lower(slot),lower(slot)+interval '40 minutes','[)'),
		       'CATARACT','left','booked' FROM theatre_session WHERE id=fixture.id(%d);
		UPDATE booking SET current_observation_id=CASE WHEN booking.id=id(61) THEN id(862) ELSE id(863) END
		WHERE booking.id IN (id(61),id(861));
	`, session))
}

func TestOpeningMoveSupersessionRequiresSupervisorAndFollowUp(t *testing.T) {
	admin, runtime := fundingTestDatabase(t)
	path := submittedMoveForReadback(t, admin, runtime)
	booker := openingTestCall(t, runtime, "booker")
	booker("POST", path, `{"outcome":"conflict"}`, "\"2\"", "conflict", 201)
	fundingTestExec(t, admin, `
		INSERT INTO theatre_session (facility_id,id,source_id,session_ref,room_id,surgeon_id,slot)
		VALUES (id(1),id(52),id(22),'S14',id(110),id(112),tstzrange(slot_start(3),slot_start(3)+interval '4 hours','[)'));
		INSERT INTO staff_grant (facility_id,staff_id,capability,role_code,scope_kind,granted_by,valid_from)
		SELECT id(1),id(13),cap,'theatre_supervisor','facility',id(13),now()
		FROM (VALUES ('reconcile_booking_move'),('supervise_booking_move'),('view_case')) role(cap);
	`)
	publishMoveDestination(t, admin, 52)
	body := readbackBody(t, admin, "superseded", "released", "unavailable", 862, 0)
	body = strings.TrimSuffix(body, "}") + fmt.Sprintf(
		`,"finalArrangement":{"disposition":"booked","bookingObservationId":%q,"reference":"hospital/third-slot","observedAt":%q}}`,
		fundingTestID(863), time.Now().UTC().Add(-time.Microsecond).Format(time.RFC3339Nano))
	booker("POST", path, body, "\"3\"", "no-supervisor", 403)
	assertMoveClaims(t, admin, 1, 4)
	outcome := openingTestCall(t, runtime, "supervisor")("POST", path, body, "\"3\"", "superseded", 201)
	if outcome["state"] != "superseded" || outcome["followUpTaskId"] == nil {
		t.Fatalf("supervisor decision: %v", outcome)
	}
	assertMoveClaims(t, admin, 0, 0)
	var suppressed, hasDisplacementTask bool
	err := admin.QueryRowContext(t.Context(), `
		SELECT confirmation_suppressed,displacement_follow_up_task_id IS NOT NULL
		FROM casebaton.move_reconciliation WHERE id=$1
	`, outcome["reconciliationId"]).Scan(&suppressed, &hasDisplacementTask)
	if err != nil || !suppressed || !hasDisplacementTask {
		t.Fatalf("suppression and displaced follow-up: %t %t %v", suppressed, hasDisplacementTask, err)
	}
}

func assertMoveClaims(t *testing.T, admin *sql.DB, people, resources int) {
	t.Helper()
	var actualPeople, actualResources int
	err := admin.QueryRowContext(t.Context(), `SELECT
		(SELECT count(*) FROM casebaton.offer_person_claim WHERE released_at IS NULL),
		(SELECT count(*) FROM casebaton.offer_resource_claim WHERE released_at IS NULL)
	`).Scan(&actualPeople, &actualResources)
	if err != nil || actualPeople != people || actualResources != resources {
		t.Fatalf("claims: %d people %d resources: %v", actualPeople, actualResources, err)
	}
}

func TestOpeningMoveWithdrawalReleasesOnlyPreparedClaims(t *testing.T) {
	admin, runtime := fundingTestDatabase(t)
	path := preparedMove(t, admin, runtime)
	fundingTestExec(t, admin, `
		INSERT INTO staff_grant (facility_id,staff_id,capability,role_code,scope_kind,granted_by,valid_from)
		VALUES (id(1),id(12),'withdraw_prepared_move','hospital_booker','facility',id(13),now());
	`)
	booker := openingTestCall(t, runtime, "booker")
	body := `{"reason":"patient withdrew before submission"}`
	result := booker("POST", path+"/withdrawals", body, "\"1\"", "withdraw", 201)
	if result["state"] != "withdrawn" || result["followUpTaskId"] == nil {
		t.Fatalf("prepared withdrawal: %v", result)
	}
	assertMoveClaims(t, admin, 0, 0)
	var booking string
	if err := admin.QueryRowContext(t.Context(), "SELECT current_observation_id FROM casebaton.booking WHERE id=fixture.id(61)").Scan(&booking); err != nil || booking != fundingTestID(71) {
		t.Fatalf("original booking after withdrawal: %s %v", booking, err)
	}
}

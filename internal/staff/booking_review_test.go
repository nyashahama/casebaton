package staff

import (
	"database/sql"
	"fmt"
	"strings"
	"testing"
)

func publishSecondCaseBooking(t *testing.T, admin *sql.DB) {
	t.Helper()
	fundingTestExec(t, admin, `
		INSERT INTO theatre_session (facility_id,id,source_id,session_ref,room_id,surgeon_id,slot)
		VALUES (id(1),id(52),id(22),'S14',id(110),id(112),tstzrange(slot_start(3),slot_start(3)+interval '4 hours','[)'));
		INSERT INTO booking (facility_id,id,case_id) VALUES (id(1),id(865),id(41));
		INSERT INTO booking_observation (facility_id,id,booking_id,case_id,session_id,source_observation_id,room_id,
		    surgeon_id,slot,listed_procedure,listed_side,disposition)
		SELECT facility_id,fixture.id(866),fixture.id(865),fixture.id(41),id,fixture.id(860),room_id,
		       surgeon_id,tstzrange(lower(slot),lower(slot)+interval '40 minutes','[)'),
		       'CATARACT','left','booked' FROM theatre_session WHERE id=fixture.id(52);
		UPDATE booking SET current_observation_id=id(866) WHERE booking.id=id(865);
	`)
}

func TestOpeningMoveRejectsDuplicateCurrentBooking(t *testing.T) {
	admin, runtime := fundingTestDatabase(t)
	path := submittedMoveForReadback(t, admin, runtime)
	publishMoveDestination(t, admin, 50)
	publishSecondCaseBooking(t, admin)
	booker := openingTestCall(t, runtime, "booker")
	bothEnds := readbackBody(t, admin, "confirmed", "released", "booked", 862, 863)
	rejected := booker("POST", path, bothEnds, "\"2\"", "confirm-with-duplicate", 409)
	if rejected["code"] != "move_readback_does_not_match" {
		t.Fatalf("readback must account for all current bookings: %v", rejected)
	}
	assertMoveClaims(t, admin, 1, 4)
	result := booker("POST", path, `{"outcome":"conflict"}`, "\"2\"", "record-conflict", 201)
	if result["state"] != "conflict" || result["followUpTaskId"] == nil {
		t.Fatalf("duplicate current booking needs an owned review: %v", result)
	}
	assertMoveClaims(t, admin, 1, 4)
}

func TestOpeningPatientContactRejectsLaterDuplicateCurrentBooking(t *testing.T) {
	admin, runtime := fundingTestDatabase(t)
	path := patientContactPath(t, admin, runtime)
	confirmContactMove(t, admin, runtime, path)
	publishSecondCaseBooking(t, admin)

	clerk := staffTestRequestForSite(t, runtime, "clerk", patientContactJournalSite(t, patientContactJournalDir(t)))
	view := patientContactTestResult(t, clerk("GET", path, "", "", "", ""), 200)
	result := patientContactTestResult(t, clerk("POST", path, patientContactBody(), "\"3\"", "contact", ""), 201)
	if view["reason"] != "booking_conflict" || result["reason"] != "booking_conflict" ||
		result["contactStatus"] != "suppressed" || result["followUpTaskId"] == nil || result["instruction"] != nil {
		t.Fatalf("later conflicting booking must suppress contact and require review: %v %v", view, result)
	}
}

func withdrawTestOpening(t *testing.T, admin, runtime *sql.DB) map[string]any {
	t.Helper()
	fundingTestExec(t, admin, `
		INSERT INTO staff_grant (facility_id,staff_id,capability,role_code,scope_kind,granted_by,valid_from)
		VALUES (id(1),id(12),'withdraw_opening','theatre_lead','facility',id(13),now());
	`)
	return openingTestCall(t, runtime, "booker")("POST", "/openings/"+fundingTestID(805)+"/withdrawals",
		`{"reason":"staffing lost"}`, "\"1\"", "withdraw-opening", 201)
}

func TestOpeningWithdrawalClosesUnsubmittedMove(t *testing.T) {
	admin, runtime := fundingTestDatabase(t)
	path := preparedMove(t, admin, runtime)
	withdrawal := withdrawTestOpening(t, admin, runtime)
	detail := openingTestCall(t, runtime, "booker")("GET", path, "", "", "", 200)
	if withdrawal["movesToReview"] != float64(0) || detail["state"] != "withdrawn" ||
		detail["followUpTaskId"] == nil || detail["nextReviewAt"] == nil {
		t.Fatalf("unsubmitted move needs withdrawal and an owned follow-up: %v", detail)
	}
	assertMoveClaims(t, admin, 0, 0)
	fundingTestExec(t, admin, `
		INSERT INTO staff_grant (facility_id,staff_id,capability,role_code,scope_kind,granted_by,valid_from)
		VALUES (id(1),id(12),'manage_task','theatre_lead','facility',id(13),now())
	`)
	booker := openingTestCall(t, runtime, "booker")
	taskPath := "/tasks/" + detail["followUpTaskId"].(string)
	task := booker("GET", taskPath, "", "", "", 200)
	closed := booker("POST", taskPath+"/actions", `{"action":"resolve","reason":"hospital-follow-up/FU-57"}`,
		fmt.Sprintf(`"%.0f"`, task["version"]), "withdrawal-followed-up", 200)
	if closed["state"] != "resolved" {
		t.Fatalf("withdrawal follow-up still outstanding: %v", closed)
	}
}

func TestOpeningWithdrawalKeepsSubmittedMoveUnderReview(t *testing.T) {
	admin, runtime := fundingTestDatabase(t)
	path := patientContactPath(t, admin, runtime)
	withdrawal := withdrawTestOpening(t, admin, runtime)
	movePath := strings.TrimSuffix(path, "/patient-contact")
	booker := openingTestCall(t, runtime, "booker")
	detail := booker("GET", movePath, "", "", "", 200)
	assertMoveClaims(t, admin, 1, 4)
	if withdrawal["movesToReview"] != float64(1) || detail["state"] != "submitted" ||
		detail["followUpTaskId"] == nil || detail["nextReviewAt"] == nil {
		t.Fatalf("submitted move needs an owned review while claims remain: %v %v", withdrawal, detail)
	}

	publishMoveDestination(t, admin, 50)
	bothEnds := readbackBody(t, admin, "confirmed", "released", "booked", 862, 863)
	result := booker("POST", movePath+"/reconciliations", bothEnds, "\"3\"", "confirmed", 201)
	if result["state"] != "confirmed" || result["followUpTaskId"] == nil || result["followUpTaskId"] == detail["followUpTaskId"] {
		t.Fatalf("after source confirmation the outstanding work should be patient follow-up: %v", result)
	}
	assertMoveClaims(t, admin, 0, 0)
	clerk := staffTestRequestForSite(t, runtime, "clerk", patientContactJournalSite(t, patientContactJournalDir(t)))
	contact := patientContactTestResult(t, clerk("POST", path, patientContactBody(), "\"4\"", "contact", ""), 201)
	if contact["reason"] != "opening_withdrawn" || contact["contactStatus"] != "suppressed" ||
		contact["instruction"] != nil || contact["followUpTaskId"] != result["followUpTaskId"] ||
		contact["ownerStaffId"] != fundingTestID(12) || contact["nextReviewAt"] == nil {
		t.Fatalf("withdrawn capacity requires callback after a hospital-confirmed move: %v", contact)
	}
}

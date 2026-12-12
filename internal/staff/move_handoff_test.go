package staff

import (
	"database/sql"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/nyashahama/casebaton/internal/staff/offers"
)

func TestOpeningMoveHandoffSurvivesLostReply(t *testing.T) {
	admin, runtime := fundingTestDatabase(t)
	move := preparedMove(t, admin, runtime)
	fundingTestExec(t, admin, "UPDATE site_control SET booking_mode='staff_mediated',booking_enabled=true WHERE facility_id=id(1)")
	fundingTestExec(t, admin, `
		INSERT INTO staff_grant (facility_id,staff_id,capability,role_code,scope_kind,granted_by,valid_from)
		VALUES (id(1),id(12),'issue_booking_instruction','hospital_booker','facility',id(13),now());
	`)
	booker := openingTestCall(t, runtime, "booker")
	submitted := booker("POST", move+"/submit", moveChecks(t, admin), "\"1\"", "submit", 201)
	t.Run("before issue", func(t *testing.T) {
		detail := booker("GET", move, "", "", "", 200)
		if detail["instructionVerificationRequired"] != false {
			t.Errorf("the initial request should be available before any issue: %v", detail)
		}
	})

	root := testBookingJournalDir(t)
	if err := os.WriteFile(filepath.Join(root, "generation"), []byte("1\n"), 0600); err != nil {
		t.Fatal(err)
	}
	site := Site{FacilityID: fundingTestID(1), FacilityCode: "F1", Accounts: map[string]string{"booker": "fixture-only"}}
	// Reopen the same journal for the new server. No process memory survives the retry.
	openBooker := func() staffTestSender {
		t.Helper()
		journal, err := offers.OpenBookingJournal(root)
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { journal.Close() })
		site.BookingJournal = journal
		return staffTestRequestForSite(t, runtime, "booker", site)
	}
	path := move + "/execution-instructions"
	send := openBooker()
	request := func(call staffTestSender, key string, wantInstruction bool) {
		t.Helper()
		reply := call("POST", path, "{}", "\"2\"", key, "")
		var body map[string]any
		if err := json.Unmarshal(reply.Body.Bytes(), &body); err != nil {
			t.Fatal(err)
		}
		if reply.Code != 201 || (body["instruction"] != nil) != wantInstruction {
			t.Fatalf("instruction %v: %d %s", wantInstruction, reply.Code, reply.Body)
		}
		if wantInstruction && body["instructionStatus"] != "issued" ||
			!wantInstruction && body["instructionStatus"] != "verify_hospital_record" {
			t.Fatalf("handoff status: %v", body)
		}
	}
	request(send, "lost-reply", true)
	restarted := openBooker()
	t.Run("after restart", func(t *testing.T) {
		reply := restarted("GET", move, "", "", "", "")
		var detail map[string]any
		if err := json.Unmarshal(reply.Body.Bytes(), &detail); err != nil {
			t.Fatal(err)
		}
		if reply.Code != 200 || detail["instructionVerificationRequired"] != true || detail["instruction"] != nil {
			t.Errorf("a reopened move must only direct the booker to verify: %d %s", reply.Code, reply.Body)
		}
	})
	queue := booker("GET", "/moves", "", "", "", 200)["items"].([]any)
	if len(queue) != 1 || queue[0].(map[string]any)["instructionVerificationRequired"] != true {
		t.Errorf("booking queue should direct this move to verification: %v", queue)
	}
	request(restarted, "lost-reply", false)
	request(restarted, "new-key", false)
	receipt := restarted("GET", "/command-receipt", "", "", "lost-reply", "issue_booking_instruction")
	var saved map[string]any
	if err := json.Unmarshal(receipt.Body.Bytes(), &saved); err != nil {
		t.Fatal(err)
	}
	if receipt.Code != 200 || saved["instruction"] != nil || saved["instructionStatus"] != "verify_hospital_record" {
		t.Fatalf("receipt exposes actionable instructions: %d %s", receipt.Code, receipt.Body)
	}
	var handoffs, markers, claims int
	var booking string
	err := admin.QueryRowContext(t.Context(), `SELECT
		(SELECT count(*) FROM casebaton.move_handoff WHERE operation_key=$1),
		(SELECT count(*) FROM casebaton.effect_marker_reference WHERE effect_key=$1),
		(SELECT count(*) FROM casebaton.offer_resource_claim WHERE released_at IS NULL),
		(SELECT current_observation_id FROM casebaton.booking WHERE id=fixture.id(61))
	`, submitted["operationKey"]).Scan(&handoffs, &markers, &claims, &booking)
	if err != nil || handoffs != 1 || markers != 1 || claims != 4 || booking != fundingTestID(71) {
		t.Fatalf("handoff/marker/claims %d/%d/%d booking %s: %v", handoffs, markers, claims, booking, err)
	}
}

func TestOpeningMoveDetailAfterVerifyOnlyIssueReply(t *testing.T) {
	admin, runtime := fundingTestDatabase(t)
	move := preparedMove(t, admin, runtime)
	fundingTestExec(t, admin, `
		UPDATE site_control SET booking_mode='staff_mediated',booking_enabled=true WHERE facility_id=id(1);
		INSERT INTO staff_grant (facility_id,staff_id,capability,role_code,scope_kind,granted_by,valid_from)
		VALUES (id(1),id(12),'issue_booking_instruction','hospital_booker','facility',id(13),now());
	`)
	booker := openingTestCall(t, runtime, "booker")
	booker("POST", move+"/submit", moveChecks(t, admin), `"1"`, "submit", 201)
	reply := booker("POST", move+"/execution-instructions", "{}", `"2"`, "verify-only", 201)
	if reply["instructionStatus"] != "verify_hospital_record" {
		t.Fatalf("the missing journal should require verification: %v", reply)
	}
	detail := booker("GET", move, "", "", "", 200)
	if detail["instructionVerificationRequired"] != true {
		t.Fatalf("the saved verify-only result should survive reopening: %v", detail)
	}
	openingTestCall(t, runtime, "clerk")("GET", move, "", "", "", 403)
}

func TestBookingJournalPreservesAnOrphanMarker(t *testing.T) {
	root := testBookingJournalDir(t)
	if err := os.WriteFile(filepath.Join(root, "generation"), []byte("1\n"), 0600); err != nil {
		t.Fatal(err)
	}
	first, err := offers.OpenBookingJournal(root)
	if err != nil {
		t.Fatal(err)
	}
	ref, fresh, err := first.MarkBooking(t.Context(), fundingTestID(1), fundingTestID(999), 1)
	first.Close()
	if err != nil || !fresh || ref == "" {
		t.Fatalf("first marker: %q %t %v", ref, fresh, err)
	}
	restored, err := offers.OpenBookingJournal(root)
	if err != nil {
		t.Fatal(err)
	}
	defer restored.Close()
	_, fresh, err = restored.MarkBooking(t.Context(), fundingTestID(1), fundingTestID(999), 1)
	if err != nil || fresh {
		t.Fatalf("a marker without a database row allowed another handoff: %t %v", fresh, err)
	}
	if err := os.WriteFile(filepath.Join(root, "generation"), []byte("2\n"), 0600); err != nil {
		t.Fatal(err)
	}
	_, fresh, err = restored.MarkBooking(t.Context(), fundingTestID(1), fundingTestID(998), 1)
	if err == nil || fresh {
		t.Fatalf("a stale generation could mark a new operation: %t %v", fresh, err)
	}
}

func testBookingJournalDir(t *testing.T) string {
	t.Helper()
	root := filepath.Join(t.TempDir(), "journal")
	if err := os.Mkdir(root, 0700); err != nil {
		t.Fatal(err)
	}
	return root
}

func TestOpeningWaitingMoveHandoff(t *testing.T) {
	admin, runtime := fundingTestDatabase(t)
	path, _ := submittedWaitingMove(t, admin, runtime)
	booker := waitingHandoffBooker(t, runtime)
	result := checkIntakeReply(t, booker("POST", path+"/execution-instructions", "{}", `"2"`, "waiting-handoff", ""), 201)
	if result["instructionStatus"] != "issued" || result["instruction"] == nil {
		t.Fatalf("waiting-list move did not issue on valid availability checks: %v", result)
	}
	replay := checkIntakeReply(t, booker("POST", path+"/execution-instructions", "{}", `"2"`, "waiting-handoff", ""), 201)
	if replay["instructionStatus"] != "verify_hospital_record" || replay["instruction"] != nil {
		t.Fatalf("handoff replay exposed another instruction: %v", replay)
	}
}

func TestOpeningWaitingMoveHandoffRejectsIndependentCheck(t *testing.T) {
	admin, runtime := fundingTestDatabase(t)
	path, checked := submittedWaitingMove(t, admin, runtime)
	// The new waiting-list witness arrives after submission. It was checked
	// before the booker's move preflight copy and after the original offer evidence.
	addWaitingMoveObservation(t, admin, runtime, checked, "independent")
	booker := waitingHandoffBooker(t, runtime)
	rejected := checkIntakeReply(t, booker("POST", path+"/execution-instructions", "{}", `"2"`, "changed-origin", ""), 409)
	if rejected["code"] != "move_no_longer_eligible" {
		t.Fatalf("recorded waiting-list check should invalidate this submission: %v", rejected)
	}
	var markers int
	if err := admin.QueryRowContext(t.Context(), "SELECT count(*) FROM casebaton.effect_marker_reference").Scan(&markers); err != nil || markers != 0 {
		t.Fatalf("unsafe handoff created an effect marker: %d %v", markers, err)
	}
	assertMoveClaims(t, admin, 1, 2)
}

func submittedWaitingMove(t *testing.T, admin, runtime *sql.DB) (string, time.Time) {
	t.Helper()
	seedOfferCandidate(t, admin)
	fundingTestExec(t, admin, `
		UPDATE site_control SET booking_mode='staff_mediated',booking_enabled=true WHERE facility_id=id(1);
		INSERT INTO staff_grant (facility_id,staff_id,capability,role_code,scope_kind,granted_by,valid_from)
		SELECT id(1),id(actor),cap,'staff','facility',id(13),now()
		FROM (VALUES (10,'record_offer_response'),(10,'record_waiting_observation'),
		             (12,'submit_booking_move'),(12,'issue_booking_instruction')) g(actor,cap);
		INSERT INTO booking_observation (facility_id,id,booking_id,case_id,session_id,source_observation_id,room_id,
		    surgeon_id,slot,listed_procedure,listed_side,disposition)
		SELECT facility_id,fixture.id(900),booking_id,case_id,session_id,id(82),room_id,surgeon_id,slot,listed_procedure,listed_side,'cancelled'
		FROM booking_observation WHERE booking_observation.id=id(71);
		UPDATE booking SET current_observation_id=id(900) WHERE booking.id=id(61);
		INSERT INTO source_entity (facility_id,id,epoch_id,entity_kind,issuer,external_key)
		VALUES (id(1),id(901),id(23),'patient','H1','P-WAITING'),(id(1),id(902),id(23),'case','theatre','C-WAITING');
		INSERT INTO identity_link_revision (facility_id,entity_id,entity_kind,revision,state,person_id,case_id,source_observation_id,verified_by)
		VALUES (id(1),id(901),'patient',1,'verified',id(31),NULL,id(84),id(12)),
		       (id(1),id(902),'case',1,'verified',NULL,id(41),id(84),id(12));
	`)
	addWaitingMoveObservation(t, admin, runtime, time.Now().UTC().Add(-time.Minute), "original")
	path, body, version := offerTestInput(t, runtime)
	clerk := openingTestCall(t, runtime, "clerk")
	offer := clerk("POST", path, body, version, "waiting-offer", 201)
	accepted := clerk("POST", "/offers/"+offer["offerId"].(string)+"/responses", syntheticAcceptance, `"1"`, "waiting-accept", 201)
	move := "/moves/" + accepted["moveId"].(string)
	checked := time.Now().UTC().Add(-time.Second)
	openingTestCall(t, runtime, "booker")("POST", move+"/submit", moveChecks(t, admin), `"1"`, "waiting-submit", 201)
	return move, checked
}

func addWaitingMoveObservation(t *testing.T, admin, runtime *sql.DB, observed time.Time, ref string) {
	t.Helper()
	path := "/sources/" + fundingTestID(22) + "/cases/" + fundingTestID(41) + "/waiting-observations"
	body := fmt.Sprintf(`{"epochId":%q,"caseRef":"C-WAITING","waitingListRef":"W2","reference":%q,"observedAt":%q}`,
		fundingTestID(23), ref, observed.Truncate(time.Microsecond).Format(time.RFC3339Nano))
	openingTestCall(t, runtime, "clerk")("POST", path, body, caseVersionHeader(t, admin), "check-"+ref, 201)
}

func waitingHandoffBooker(t *testing.T, runtime *sql.DB) staffTestSender {
	t.Helper()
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
	return staffTestRequestForSite(t, runtime, "booker", site)
}

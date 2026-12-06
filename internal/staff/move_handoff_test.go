package staff

import (
	"encoding/json"
	"os"
	"path/filepath"
	"testing"
)

func TestOpeningMoveHandoffSurvivesLostReply(t *testing.T) {
	admin, runtime := fundingTestDatabase(t)
	move := preparedMove(t, admin, runtime)
	fundingTestExec(t, admin, "UPDATE site_control SET booking_mode='staff_mediated',booking_enabled=true WHERE facility_id=id(1)")
	fundingTestExec(t, admin, `
		INSERT INTO staff_grant (facility_id,staff_id,capability,role_code,scope_kind,granted_by,valid_from)
		VALUES (id(1),id(12),'issue_booking_instruction','hospital_booker','facility',id(13),now());
	`)
	submitted := openingTestCall(t, runtime, "booker")("POST", move+"/submit", moveChecks(t, admin), "\"1\"", "submit", 201)

	root := testBookingJournalDir(t)
	if err := os.WriteFile(filepath.Join(root, "generation"), []byte("1\n"), 0600); err != nil {
		t.Fatal(err)
	}
	site := LocalSite{FacilityID: fundingTestID(1), FacilityCode: "F1", Accounts: map[string]string{"booker": "fixture-only"}}
	// Reopen the same journal for the new server. No process memory survives the retry.
	openBooker := func() staffTestSender {
		t.Helper()
		journal, err := OpenBookingJournal(root)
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

func TestBookingJournalPreservesAnOrphanMarker(t *testing.T) {
	root := testBookingJournalDir(t)
	if err := os.WriteFile(filepath.Join(root, "generation"), []byte("1\n"), 0600); err != nil {
		t.Fatal(err)
	}
	first, err := OpenBookingJournal(root)
	if err != nil {
		t.Fatal(err)
	}
	ref, fresh, err := first.MarkBooking(t.Context(), fundingTestID(1), fundingTestID(999), 1)
	first.Close()
	if err != nil || !fresh || ref == "" {
		t.Fatalf("first marker: %q %t %v", ref, fresh, err)
	}
	restored, err := OpenBookingJournal(root)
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

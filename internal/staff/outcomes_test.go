package staff

import (
	"database/sql"
	"encoding/json"
	"fmt"
	"strings"
	"testing"
	"time"
)

func seedOutcomeCases(t *testing.T, admin *sql.DB) time.Time {
	t.Helper()
	fundingTestExec(t, admin, `
		INSERT INTO staff_grant (facility_id,staff_id,capability,role_code,scope_kind,granted_by,valid_from)
		SELECT id(1),id(who),cap,'test_outcomes','facility',id(13),now()
		FROM (VALUES (10,'record_register_outcome'),(10,'record_slot_disposition'),
		            (11,'record_finance_posting'),(12,'record_slot_disposition'),(12,'view_case')) AS grants(who,cap);
		INSERT INTO source_observation (facility_id,id,epoch_id,observation_kind,source_locator,observed_at,observed_by)
		SELECT id(1),id(n),id(23),kind,'outcome-fixture-' || n,now()-interval '1 hour',id(12)
		FROM (VALUES (180,'outcome_register'),(181,'outcome_register'),(182,'outcome_register'),
		             (183,'outcome_finance'),(184,'outcome_finance'),(185,'outcome_finance'),(186,'outcome_slot')) AS evidence(n,kind);
		INSERT INTO theatre_session (facility_id,id,source_id,session_ref,room_id,surgeon_id,slot)
		VALUES (id(1),id(53),id(22),'past-1',id(110),id(112),tstzrange(now()-interval '2 days 1 hour',now()-interval '2 days','[)'));
	`)
	var happened time.Time
	if err := admin.QueryRowContext(t.Context(), `SELECT lower(slot) FROM casebaton.theatre_session WHERE id=fixture.id(53)`).Scan(&happened); err != nil {
		t.Fatal(err)
	}
	return happened
}

func registerTestBody(source int, happened time.Time, status string) string {
	return fmt.Sprintf(`{"kind":"register","register":{"sourceObservationId":%q,"operationRef":"register-1","sessionId":%q,"procedureCode":"CATARACT","side":"left","disposition":%q,"happenedAt":%q}}`,
		fundingTestID(source), fundingTestID(53), status, happened.Format(time.RFC3339Nano))
}

func outcomeRegisterCorrection(t *testing.T, body string, prior any) string {
	t.Helper()
	var input map[string]any
	if err := json.Unmarshal([]byte(body), &input); err != nil {
		t.Fatal(err)
	}
	input["register"].(map[string]any)["previousRevisionId"] = prior
	encoded, err := json.Marshal(input)
	if err != nil {
		t.Fatal(err)
	}
	return string(encoded)
}

func outcomeCaseVersion(t *testing.T, runtime *sql.DB, actor, caseID string) string {
	t.Helper()
	result := staffTestRequest(t, runtime, actor)("GET", "/cases/"+caseID, "", "", "", "")
	if result.Code != 200 || result.Header().Get("ETag") == "" {
		t.Fatalf("case version unavailable: %d %s", result.Code, result.Body)
	}
	return result.Header().Get("ETag")
}

func TestOpeningRegisterOutcomeAppendsReviewedRevisions(t *testing.T) {
	admin, runtime := fundingTestDatabase(t)
	happened := seedOutcomeCases(t, admin)
	clerk := openingTestCall(t, runtime, "clerk")
	path := "/cases/" + fundingTestID(40) + "/outcomes"
	first := registerTestBody(180, happened, "completed")
	initial := outcomeCaseVersion(t, runtime, "clerk", fundingTestID(40))
	clerk("POST", path, first, "", "requires-version", 428)
	clerk("POST", path, first, `"1"`, "stale", 412)
	openingTestCall(t, runtime, "liaison")("POST", path, first, initial, "wrong-grant", 403)
	saved := clerk("POST", path, first, initial, "performed", 201)
	replay := clerk("POST", path, first, initial, "performed", 201)
	if saved["revision"] != float64(1) || saved["registerRevisionId"] == nil || saved["commandId"] != replay["commandId"] {
		t.Fatalf("register and replay: %v %v", saved, replay)
	}
	version := fmt.Sprintf("%q", fmt.Sprint(saved["caseVersion"]))
	clerk("POST", path, first, version, "duplicate-reference", 409)
	correction := outcomeRegisterCorrection(t, registerTestBody(181, happened, "voided"), saved["registerRevisionId"])
	revised := clerk("POST", path, correction, version, "correction", 201)
	current := clerk("GET", path, "", "", "", 200)
	register := current["register"].([]any)
	if len(register) != 1 || register[0].(map[string]any)["registerRevisionId"] != revised["registerRevisionId"] || current["finance"] != nil {
		t.Fatalf("register view returned the wrong revision or crossed roles: %v", current)
	}
	clerk("POST", path, correction, fmt.Sprintf("%q", fmt.Sprint(revised["caseVersion"])), "stale-revision", 412)
	var entries, revisions, currentCompleted int
	err := admin.QueryRowContext(t.Context(), `SELECT
		(SELECT count(*) FROM casebaton.operative_register_entry),
		(SELECT count(*) FROM casebaton.operative_register_revision),
		(SELECT count(*) FROM casebaton.operative_register_revision WHERE revision=2 AND disposition='completed')`,
	).Scan(&entries, &revisions, &currentCompleted)
	if err != nil || entries != 1 || revisions != 2 || currentCompleted != 0 {
		t.Fatalf("register chain: %d entries %d revisions %d current completions: %v", entries, revisions, currentCompleted, err)
	}
	receipt := staffTestRequest(t, runtime, "clerk")("GET", "/command-receipt", "", "", "performed", "record_register_outcome")
	if receipt.Code != 200 {
		t.Fatalf("register receipt: %d %s", receipt.Code, receipt.Body)
	}
	fundingTestExec(t, admin, `UPDATE staff_grant SET revoked_at=clock_timestamp(),revoked_by=id(13) WHERE capability='record_register_outcome';`)
	clerk("POST", path, first, initial, "performed", 403)
	receipt = staffTestRequest(t, runtime, "clerk")("GET", "/command-receipt", "", "", "performed", "record_register_outcome")
	if receipt.Code != 403 {
		t.Fatalf("revoked register receipt: %d %s", receipt.Code, receipt.Body)
	}
}

func financeTestBody(source int, ref, kind string, amount int, date string, original any) string {
	link := ""
	if original != nil {
		link = fmt.Sprintf(`,"reversesPostingId":%q`, original)
	}
	return fmt.Sprintf(`{"kind":"finance","finance":{"sourceObservationId":%q,"postingRef":%q,"kind":%q,"currency":"ZAR","amountMinor":%d,"postedOn":%q,"settledOn":%q%s}}`,
		fundingTestID(source), ref, kind, amount, date, date, link)
}

func TestOpeningFinanceReversalPostsOnce(t *testing.T) {
	admin, runtime := fundingTestDatabase(t)
	happened := seedOutcomeCases(t, admin)
	date := happened.UTC().Format("2006-01-02")
	liaison := openingTestCall(t, runtime, "liaison")
	path := "/cases/" + fundingTestID(40) + "/outcomes"
	receipt := financeTestBody(184, "receipt-1", "collection", 12000, date, nil)
	initial := outcomeCaseVersion(t, runtime, "liaison", fundingTestID(40))
	openingTestCall(t, runtime, "clerk")("POST", path, receipt, initial, "finance-denied", 403)
	saved := liaison("POST", path, receipt, initial, "receipt", 201)
	rev := financeTestBody(185, "refund-1", "reversal", -12000, date, saved["postingId"])
	version := fmt.Sprintf("%q", fmt.Sprint(saved["caseVersion"]))
	reversed := liaison("POST", path, rev, version, "refund", 201)
	current := liaison("GET", path, "", "", "", 200)
	if len(current["finance"].([]any)) != 2 || current["register"] != nil {
		t.Fatalf("ledger view lost a posting or crossed roles: %v", current)
	}
	replay := liaison("POST", path, rev, version, "refund", 201)
	if reversed["commandId"] != replay["commandId"] || reversed["amountMinor"] != float64(-12000) {
		t.Fatalf("reversal and replay: %v %v", reversed, replay)
	}
	next := fmt.Sprintf("%q", fmt.Sprint(reversed["caseVersion"]))
	liaison("POST", path, rev, next, "duplicate-source-posting", 409)
	liaison("POST", path, financeTestBody(183, "refund-2", "reversal", -1, date, saved["postingId"]), next, "over-refund", 422)
	liaison("POST", "/cases/"+fundingTestID(41)+"/outcomes", receipt, initial, "other-case", 404)
	var entries, signedTotal, original int
	err := admin.QueryRowContext(t.Context(), "SELECT count(*),sum(amount_minor),max(amount_minor) FROM casebaton.finance_posting").Scan(&entries, &signedTotal, &original)
	if err != nil || entries != 2 || signedTotal != 0 || original != 12000 {
		t.Fatalf("ledger: %d entries signed %d original %d: %v", entries, signedTotal, original, err)
	}
}

func TestOpeningRegisterShowsConfirmedMoveChoicesForSelectedCase(t *testing.T) {
	admin, runtime := fundingTestDatabase(t)
	seedOutcomeCases(t, admin)
	reconciliation := submittedMoveForReadback(t, admin, runtime)
	register := openingTestCall(t, runtime, "clerk")
	booker := openingTestCall(t, runtime, "booker")
	path := "/cases/" + fundingTestID(41) + "/outcomes"
	t.Run("pending move is excluded", func(t *testing.T) {
		before := register("GET", path, "", "", "", 200)
		moves, ok := before["confirmedMoves"].([]any)
		if !ok || len(moves) != 0 {
			t.Errorf("pending moves must not be offered: %v", before)
		}
	})
	publishMoveDestination(t, admin, 50)
	confirmed := booker("POST", reconciliation, readbackBody(t, admin, "confirmed", "released", "booked", 862, 863), `"2"`, "confirmed", 201)
	t.Run("booking is scoped to case and role", func(t *testing.T) {
		other := register("GET", "/cases/"+fundingTestID(40)+"/outcomes", "", "", "", 200)
		if moves, ok := other["confirmedMoves"].([]any); !ok || len(moves) != 0 {
			t.Errorf("register returned a move for another case: %v", other)
		}
		finance := openingTestCall(t, runtime, "liaison")("GET", path, "", "", "", 200)
		if _, present := finance["confirmedMoves"]; present {
			t.Errorf("a finance reviewer received booking choices: %v", finance)
		}
	})
	current := register("GET", path, "", "", "", 200)
	moves, ok := current["confirmedMoves"].([]any)
	if !ok || len(moves) != 1 {
		t.Fatalf("register writer should see one confirmed choice: %v", current)
	}
	move := moves[0].(map[string]any)
	if move["moveId"] != confirmed["moveId"] || move["sessionId"] != fundingTestID(50) || move["sessionRef"] != "S11" ||
		move["startsAt"] == nil || move["confirmedAt"] == nil {
		t.Fatalf("confirmed choice should identify the actual destination session and confirmation: %v", move)
	}
}

func TestOpeningSlotDispositionDoesNotRecordAnOperation(t *testing.T) {
	admin, runtime := fundingTestDatabase(t)
	seedOutcomeCases(t, admin)
	reconciliation := submittedMoveForReadback(t, admin, runtime)
	booker := openingTestCall(t, runtime, "booker")
	publishMoveDestination(t, admin, 50)
	booker("POST", reconciliation, readbackBody(t, admin, "confirmed", "released", "booked", 862, 863), `"2"`, "confirmed", 201)
	path := strings.TrimSuffix(reconciliation, "/reconciliations") + "/slot-dispositions"
	body := fmt.Sprintf(`{"endpointKind":"origin","sourceObservationId":%q,"disposition":"idle"}`, fundingTestID(186))
	booker("POST", path, body, `"2"`, "stale", 412)
	saved := booker("POST", path, body, `"3"`, "idle", 201)
	current := booker("GET", path, "", "", "", 200)
	if current["hasOriginSlot"] != true || current["hasDestinationSlot"] != true || current["choices"] == nil || current["destinationChoices"] == nil {
		t.Fatalf("missing slot choices: %v", current)
	}
	slots := current["items"].([]any)
	if len(slots) != 1 || slots[0].(map[string]any)["slotRevisionId"] != saved["slotRevisionId"] {
		t.Fatalf("slot view lost the current revision: %v", current)
	}
	if saved["disposition"] != "idle" || saved["slotRevisionId"] == nil {
		t.Fatalf("slot disposition: %v", saved)
	}
	var completed int
	if err := admin.QueryRowContext(t.Context(), "SELECT count(*) FROM casebaton.operative_register_revision").Scan(&completed); err != nil || completed != 0 {
		t.Fatalf("confirming a move and classifying its slot records %d operations: %v", completed, err)
	}
}

package staff

import (
	"database/sql"
	"encoding/json"
	"fmt"
	"net/http/httptest"
	"strings"
	"testing"
)

func seedOfferCandidate(t *testing.T, admin *sql.DB) {
	t.Helper()
	seedCandidateOpening(t, admin)
	fundingTestExec(t, admin, `
		INSERT INTO staff_grant (facility_id,staff_id,capability,role_code,scope_kind,granted_by,valid_from)
		SELECT id(1),id(actor),cap,'theatre_clerk','facility',id(13),now()
		FROM (VALUES (10,'review_opening_candidates'),(10,'create_offer'),(12,'create_offer'),(12,'view_case')) g(actor,cap);
		INSERT INTO site_policy (facility_id,id,revision,effective_from,approved_by,rules)
		VALUES (id(1),id(820),2,now(),id(13),'{"offerWindowMinutes":30,"candidateReview":{
		    "priorityOrder":["urgent","routine"],
		    "requirements":[{"kind":"clinical","maxAgeHours":24},{"kind":"anaesthesia","maxAgeHours":24},{"kind":"resources","maxAgeHours":24}]
		}}');
		INSERT INTO funding_authority (facility_id,policy_id,source_id,issuer,max_age)
		SELECT facility_id,id(820),source_id,issuer,max_age FROM funding_authority WHERE policy_id=id(20);
		UPDATE site_control SET policy_id=id(820),offers_enabled=true WHERE facility_id=id(1);
		INSERT INTO reserve_permission (facility_id,case_id,id,version,decision,respondent_ref,authority_ref,channel,verified_channel_ref,captured_by_staff_id)
		VALUES (id(1),id(41),id(821),1,'opted_in','patient','checked','phone','verified-phone',id(10));
		INSERT INTO readiness_evidence (facility_id,id,case_id,opening_id,kind,status,issuer,verified_by,
		    source_observation_id,policy_id,procedure_code,side,plan_ref,provider_id,valid_dates)
		SELECT id(1),id(key),id(41),id(805),kind,status,issuer,id(13),id(84),id(820),
		       'CATARACT','left','A',id(112),daterange(slot_start(0)::date,slot_start(0)::date,'[]')
		FROM (VALUES (823,'clinical','verified','hospital'),(824,'anaesthesia','verified','hospital'),
		             (825,'resources','verified','hospital'),(826,'funding','approved','SCHEME')) d(key,kind,status,issuer);
		INSERT INTO work_task (facility_id,case_id,requirement_kind,context_kind,opening_id,owner_staff_id,due_at,state,evidence_id)
		VALUES (id(1),id(41),'funding','opening',id(805),id(11),slot_start(0),'resolved',id(826));
	`)
}

// Keep the applicant's current observation and the exact policy alongside the version from the list.
func offerTestInput(t *testing.T, db *sql.DB) (path, body, version string) {
	t.Helper()
	call := openingTestCall(t, db, "clerk")
	path = "/openings/" + fundingTestID(805)
	list := call("GET", path+"/candidates", "", "", "", 200)
	item := list["items"].([]any)[0].(map[string]any)
	if item["eligible"] != true {
		t.Fatalf("fixture candidate lacks ready evidence: %v", item)
	}
	return path + "/offers", fmt.Sprintf(`{"caseId":%q,"caseVersion":%.0f,"policyId":%q,"permissionVersion":%.0f,
		"originObservationId":%q,"destinationObservationId":%q}`, item["caseId"], item["caseVersion"], list["policyId"],
		item["permissionVersion"], item["originObservationId"], list["destinationObservationId"]), fmt.Sprintf(`"%.0f"`, list["openingVersion"])
}

// Enter through sign-in and the HTTP handler, with the regular restricted database role.
func TestOpeningOfferClaimsExactlyOnce(t *testing.T) {
	admin, runtime := fundingTestDatabase(t)
	seedOfferCandidate(t, admin)
	path, body, version := offerTestInput(t, runtime)
	clerk := openingTestCall(t, runtime, "clerk")
	liaison := openingTestCall(t, runtime, "liaison")
	liaison("POST", path, body, version, "no-grant", 403)
	clerk("POST", path, body, `"2"`, "stale-opening", 412)
	changed := strings.Replace(body, fundingTestID(71), fundingTestID(70), 1)
	clerk("POST", path, changed, version, "stale-origin", 412)

	// Two signed-in staff race distinct intents against the same patient and theatre time.
	first := staffTestRequest(t, runtime, "clerk")
	second := staffTestRequest(t, runtime, "booker")
	type result struct {
		response *httptest.ResponseRecorder
		key      string
		send     staffTestSender
	}
	results := make(chan result, 2)
	start := make(chan struct{})
	for i, send := range []staffTestSender{first, second} {
		key := fmt.Sprintf("race-%d", i)
		go func() {
			<-start
			results <- result{send("POST", path, body, version, key, ""), key, send}
		}()
	}
	close(start)
	winner, loser := <-results, <-results
	if winner.response.Code == 409 {
		winner, loser = loser, winner
	}
	if winner.response.Code != 201 || loser.response.Code != 409 || !strings.Contains(loser.response.Body.String(), "resource_claimed") {
		t.Fatalf("race: %d %s and %d %s", winner.response.Code, winner.response.Body, loser.response.Code, loser.response.Body)
	}
	var saved, retry, receipt map[string]any
	if err := json.Unmarshal(winner.response.Body.Bytes(), &saved); err != nil {
		t.Fatal(err)
	}
	replayed := winner.send("POST", path, body, version, winner.key, "")
	recovered := winner.send("GET", "/command-receipt", "", "", winner.key, "create_offer")
	if err := json.Unmarshal(replayed.Body.Bytes(), &retry); err != nil {
		t.Fatal(err)
	}
	if err := json.Unmarshal(recovered.Body.Bytes(), &receipt); err != nil {
		t.Fatal(err)
	}
	if saved["state"] != "open" || saved["commandId"] == nil || replayed.Code != 201 || recovered.Code != 200 ||
		retry["commandId"] != saved["commandId"] || receipt["offerId"] != saved["offerId"] {
		t.Fatalf("offer retry or receipt: %v %v %v", saved, retry, receipt)
	}
	var offers, people, resources, decisions, proofs, commands, moves int
	var original string
	err := admin.QueryRowContext(t.Context(), `SELECT
		(SELECT count(*) FROM casebaton.offer),
		(SELECT count(*) FROM casebaton.offer_person_claim WHERE released_at IS NULL),
		(SELECT count(*) FROM casebaton.offer_resource_claim WHERE released_at IS NULL),
		(SELECT count(*) FROM casebaton.eligibility_decision),
		(SELECT count(*) FROM casebaton.eligibility_evidence),
		(SELECT count(*) FROM casebaton.command_receipt WHERE operation='create_offer'),
		(SELECT count(*) FROM casebaton.booking_move),
		(SELECT current_observation_id FROM casebaton.booking WHERE id=fixture.id(61))
	`).Scan(&offers, &people, &resources, &decisions, &proofs, &commands, &moves, &original)
	if err != nil || offers != 1 || people != 1 || resources != 4 || decisions != 1 || proofs != 4 ||
		commands != 1 || moves != 0 || original != fundingTestID(71) {
		t.Fatalf("offer/people/resources/decisions/proofs/commands/moves %d/%d/%d/%d/%d/%d/%d, booking %s: %v",
			offers, people, resources, decisions, proofs, commands, moves, original, err)
	}
}

func TestOpeningOfferHonoursPriorityForWaitingCases(t *testing.T) {
	admin, runtime := fundingTestDatabase(t)
	seedOfferCandidate(t, admin)
	path, body, version := offerTestInput(t, runtime)
	fundingTestExec(t, admin, `
		INSERT INTO person (facility_id,id) VALUES (id(1),id(32));
		INSERT INTO operative_case (facility_id,id,person_id,practice_id,clinical_owner_id,procedure_code,
		        side,plan_ref,priority,waiting_since,waiting_list_ref)
		VALUES (id(1),id(42),id(32),id(21),id(13),'CATARACT','right','A','urgent',now(),'W3');
		INSERT INTO booking_endpoint (facility_id,id,source_observation_id,verifier_staff_id,disposition,case_id,waiting_list_ref)
		VALUES (id(1),id(844),id(84),id(12),'waiting',id(42),'W3');
		INSERT INTO reserve_permission (facility_id,case_id,version,decision,respondent_ref,authority_ref,channel,
		        verified_channel_ref,captured_by_staff_id)
		VALUES (id(1),id(42),1,'opted_in','patient','checked','phone','verified-phone',id(10));
		INSERT INTO readiness_evidence (facility_id,id,case_id,opening_id,kind,status,issuer,verified_by,
		    source_observation_id,policy_id,procedure_code,side,plan_ref,provider_id,valid_dates)
		SELECT id(1),id(key),id(42),id(805),kind,status,issuer,id(13),id(84),id(820),
		       'CATARACT','right','A',id(112),daterange(slot_start(0)::date,slot_start(0)::date,'[]')
		FROM (VALUES (845,'clinical','verified','hospital'),(846,'anaesthesia','verified','hospital'),
		             (847,'resources','verified','hospital'),(848,'funding','approved','SCHEME')) d(key,kind,status,issuer);
		INSERT INTO work_task (facility_id,case_id,requirement_kind,context_kind,opening_id,owner_staff_id,due_at,state,evidence_id)
		VALUES (id(1),id(42),'funding','opening',id(805),id(11),slot_start(0),'resolved',id(848));
	`)
	clerk := openingTestCall(t, runtime, "clerk")
	blocked := clerk("POST", path, body, version, "later-case", 409)
	if blocked["code"] != "higher_priority_candidate" {
		t.Fatalf("expected the urgent case to go first: %v", blocked)
	}
	path, first, version := offerTestInput(t, runtime)
	offer := clerk("POST", path, first, version, "waiting-case", 201)
	var origin string
	var resources int
	err := admin.QueryRowContext(t.Context(), `SELECT
		(SELECT origin_endpoint_id FROM casebaton.offer WHERE id=$1),
		(SELECT count(*) FROM casebaton.offer_resource_claim WHERE offer_id=$1 AND released_at IS NULL)
	`, offer["offerId"]).Scan(&origin, &resources)
	if err != nil || origin != fundingTestID(844) || resources != 2 || offer["caseId"] != fundingTestID(42) {
		t.Fatalf("waiting case must use its own endpoint and claim only the destination: %v %s %d %v", offer, origin, resources, err)
	}
}

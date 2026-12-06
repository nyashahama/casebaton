package staff

import (
	"fmt"
	"slices"
	"strings"
	"testing"
	"time"
)

func TestOpeningCandidatesExplainEligibility(t *testing.T) {
	admin, runtime := fundingTestDatabase(t)
	seedCandidateOpening(t, admin)
	fundingTestExec(t, admin, `
		INSERT INTO staff_grant (facility_id,staff_id,capability,role_code,scope_kind,granted_by,valid_from)
		SELECT id(1),id(actor),'review_opening_candidates','coordinator','facility',id(13),now()
		FROM (VALUES (10),(11)) actor(actor);
	`)
	clerk := openingTestCall(t, runtime, "clerk")
	liaison := openingTestCall(t, runtime, "liaison")
	booker := openingTestCall(t, runtime, "booker")
	path := "/openings/" + fundingTestID(805) + "/candidates"
	booker("GET", path, "", "", "", 403)
	clerk("GET", path, "", "", "", 422)
	fundingTestExec(t, admin, `
		INSERT INTO site_policy (facility_id,id,revision,effective_from,approved_by,rules)
		VALUES (id(1),id(820),2,now(),id(13),'{"candidateReview":{
		  "priorityOrder":["urgent","routine"],
		  "requirements":[{"kind":"clinical","maxAgeHours":24},{"kind":"anaesthesia","maxAgeHours":24},{"kind":"resources","maxAgeHours":24}]
		}}');
		INSERT INTO funding_authority (facility_id,policy_id,source_id,issuer,max_age)
		SELECT facility_id,id(820),source_id,issuer,max_age FROM funding_authority WHERE policy_id=id(20);
		UPDATE site_control SET policy_id=id(820) WHERE facility_id=id(1);
		INSERT INTO operative_case (facility_id,id,person_id,practice_id,clinical_owner_id,procedure_code,side,
		        plan_ref,priority,waiting_since,waiting_list_ref)
		VALUES (id(1),id(42),id(30),id(21),id(13),'CATARACT','right','A','urgent',now(),'W3');
		INSERT INTO reserve_permission (facility_id,case_id,id,version,decision,respondent_ref,authority_ref,channel,verified_channel_ref,captured_by_staff_id)
		VALUES (id(1),id(41),id(821),1,'opted_in','patient','checked','phone','verified-phone',id(10)),
		       (id(1),id(42),id(822),1,'opted_in','patient','checked','phone','verified-phone',id(10));
	`)
	rows := func(call func(string, string, string, string, string, int) map[string]any, url string) []any {
		return call("GET", url, "", "", "", 200)["items"].([]any)
	}
	contains := func(item map[string]any, code string) bool {
		return slices.Contains(item["blockers"].([]any), any(code))
	}
	page := clerk("GET", path+"?limit=1", "", "", "", 200)
	items := page["items"].([]any)
	if len(items) != 1 || items[0].(map[string]any)["caseId"] != fundingTestID(42) {
		t.Fatalf("site priority order: %v", page)
	}
	monday := rows(clerk, path+"?limit=1&cursor="+page["nextCursor"].(string))[0].(map[string]any)
	if monday["caseId"] != fundingTestID(41) || monday["eligible"] != false ||
		!contains(monday, "funding_required") || !contains(monday, "clinical_required") {
		t.Fatalf("booked Wednesday candidate appeared ready for Monday: %v", monday)
	}
	if permitted := rows(liaison, path); len(permitted) != 1 || permitted[0].(map[string]any)["caseId"] != fundingTestID(41) {
		t.Fatalf("candidate list crossed the liaison's assignment: %v", permitted)
	}

	casePath := "/cases/" + fundingTestID(41)
	funding := liaison("GET", casePath+"?openingId="+fundingTestID(805), "", "", "", 200)
	proof := fundingTestProof(t, funding["bookingDate"].(string), time.Now().UTC().Add(-time.Minute).Format(time.RFC3339), "RESTRICTED-MONDAY-REF")
	proof = strings.Replace(proof, `"bookingId":"`+fundingTestID(60)+`"`,
		fmt.Sprintf(`"openingId":%q,"openingVersion":1`, fundingTestID(805)), 1)
	liaison("POST", casePath+"/evidence", proof, fmt.Sprintf(`"%.0f"`, funding["caseVersion"]), "monday", 200)
	monday = rows(clerk, path)[1].(map[string]any)
	if monday["eligible"] != false || contains(monday, "funding_required") || !contains(monday, "clinical_required") {
		t.Fatalf("funding is a separate check: %v", monday)
	}

	// These are observations of clinical and resource decisions already taken by the responsible team.
	fundingTestExec(t, admin, `
		INSERT INTO readiness_evidence (facility_id,id,case_id,opening_id,kind,status,issuer,verified_by,
		    source_observation_id,policy_id,procedure_code,side,provider_id,valid_dates)
		SELECT id(1),id(key),id(41),id(805),kind,'verified','hospital',id(13),id(84),id(820),
		       'CATARACT','left',id(112),daterange(slot_start(0)::date,slot_start(0)::date,'[]')
		FROM (VALUES (823,'clinical'),(824,'anaesthesia'),(825,'resources')) decision(key,kind);
	`)
	monday = rows(clerk, path)[1].(map[string]any)
	if monday["eligible"] != true || len(monday["blockers"].([]any)) != 0 || strings.Contains(fmt.Sprint(monday), "RESTRICTED-MONDAY-REF") {
		t.Fatalf("scoped candidate output: %v", monday)
	}
	fundingTestExec(t, admin, `UPDATE booking SET current_observation_id=id(70) WHERE booking.id=id(60);`)
	monday = rows(clerk, path)[1].(map[string]any)
	if monday["eligible"] != false || !contains(monday, "capacity_occupied") {
		t.Fatalf("a booking filled the opening but the candidate still showed eligible: %v", monday)
	}
	fundingTestExec(t, admin, `UPDATE booking SET current_observation_id=id(801) WHERE booking.id=id(60);`)

	// A later adverse finding supersedes the previous positive check.
	fundingTestExec(t, admin, `
		INSERT INTO readiness_evidence (facility_id,case_id,opening_id,kind,status,issuer,verified_by,
		    source_observation_id,policy_id,procedure_code,side,provider_id,valid_dates,supersedes_id)
		VALUES (id(1),id(41),id(805),'clinical','withdrawn','hospital',id(13),id(84),id(820),'CATARACT','left',id(112),
		    daterange(slot_start(0)::date,slot_start(0)::date,'[]'),id(823));
		INSERT INTO reserve_permission (facility_id,case_id,version,previous_id,decision,respondent_ref,authority_ref,captured_by_staff_id)
		VALUES (id(1),id(41),2,id(821),'withdrawn','patient','checked',id(10));
	`)
	monday = rows(clerk, path)[1].(map[string]any)
	if monday["eligible"] != false || !contains(monday, "reserve_withdrawn") || !contains(monday, "clinical_required") {
		t.Fatalf("candidate survived withdrawal: %v", monday)
	}
	fundingTestExec(t, admin, `
		UPDATE opening SET state='withdrawn',version=version+1,withdrawn_by_staff_id=id(12),
		    withdrawn_at=clock_timestamp(),withdrawal_reason='staff unavailable' WHERE opening.id=id(805);
	`)
	monday = rows(clerk, path)[1].(map[string]any)
	if monday["eligible"] != false || !contains(monday, "opening_unavailable") {
		t.Fatalf("withdrawn opening could still be offered: %v", monday)
	}
	clerk("GET", path+"?limit=1&cursor="+page["nextCursor"].(string), "", "", "", 409)
}

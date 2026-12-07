package staff

import (
	"fmt"
	"testing"
	"time"
)

func TestSiteRoleCapabilitiesPharmacyAndFinance(t *testing.T) {
	admin, runtime := fundingTestDatabase(t)
	seedCandidateOpening(t, admin)
	fundingTestExec(t, admin, `
		INSERT INTO site_policy (facility_id,id,revision,effective_from,approved_by,rules)
		SELECT p.facility_id,id(830),p.revision+1,now(),p.approved_by,
		       p.rules || '{"readinessIssuers":{"clinical":["theatre"],"anaesthesia":["theatre"],"resources":["theatre"]},
		                    "candidateReview":{"priorityOrder":["urgent","routine"],"requirements":[
		                        {"kind":"clinical","maxAgeHours":24},{"kind":"anaesthesia","maxAgeHours":24},{"kind":"resources","maxAgeHours":24}]}}'::jsonb
		FROM site_control sc JOIN site_policy p ON (p.facility_id,p.id)=(sc.facility_id,sc.policy_id)
		WHERE sc.facility_id=id(1);
		UPDATE site_control SET policy_id=id(830) WHERE facility_id=id(1);
		INSERT INTO staff (facility_id,id,issuer,subject) VALUES
			(id(1),id(17),'urn:fixture','pharmacy'),
			(id(1),id(18),'urn:fixture','finance');
		INSERT INTO staff_profile (facility_id,staff_id,display_name,email,updated_by) VALUES
			(id(1),id(13),'Lerato N.','supervisor@hospital.example',id(13)),
			(id(1),id(17),'Joseph T.','pharmacy@hospital.example',id(13)),
			(id(1),id(18),'Marike V.','finance@hospital.example',id(13));
		INSERT INTO staff_grant (facility_id,staff_id,capability,role_code,scope_kind,granted_by,valid_from)
		SELECT id(1),id(v.n),r.capability,v.role,r.scope_kind,id(13),now()
		FROM (VALUES (17,'pharmacy'),(18,'finance_reviewer'),(13,'register_reviewer')) v(n,role)
		CROSS JOIN LATERAL role_capabilities(v.role) r;
	`)

	pharmacy := openingTestCall(t, runtime, "pharmacy")
	finance := openingTestCall(t, runtime, "finance")
	supervisor := openingTestCall(t, runtime, "supervisor")

	// Pharmacy can list staffed openings, inspect case target, record booking & opening resource evidence, and view assigned tasks with display names.
	openings := pharmacy("GET", "/openings", "", "", "", 200)["items"].([]any)
	if len(openings) != 1 || openings[0].(map[string]any)["openingId"] != fundingTestID(805) {
		t.Fatalf("pharmacy could not list staffed openings: %v", openings)
	}
	openingCase := pharmacy("GET", "/cases/"+fundingTestID(41)+"?openingId="+fundingTestID(805), "", "", "", 200)
	date := openingCase["bookingDate"].(string)
	observed := time.Now().UTC().Add(-5 * time.Minute).Format(time.RFC3339)
	evidenceBody := fmt.Sprintf(`{"kind":"resources","status":"verified","issuer":"theatre","sourceRef":"IOL-STOCK-1","observedAt":%q,
		"openingId":%q,"openingVersion":%.0f,
		"scope":{"facilityId":"F1","providerId":%q,"procedure":%q,"side":%q,"validFrom":%q,"validThrough":%q}}`,
		observed, fundingTestID(805), openingCase["openingVersion"].(float64),
		openingCase["providerId"].(string), openingCase["procedure"].(string), openingCase["side"].(string), date, date)
	saved := pharmacy("POST", "/cases/"+fundingTestID(41)+"/evidence", evidenceBody,
		fmt.Sprintf(`"%.0f"`, openingCase["caseVersion"].(float64)), "pharm-open-1", 200)
	taskID := saved["taskId"].(string)
	tasks := pharmacy("GET", "/tasks?state=all", "", "", "", 200)["items"].([]any)
	if len(tasks) != 1 || tasks[0].(map[string]any)["taskId"] != taskID ||
		tasks[0].(map[string]any)["ownerName"] != "Joseph T." ||
		tasks[0].(map[string]any)["escalationOwnerName"] != "Lerato N." {
		t.Fatalf("pharmacy task list missing display names or row: %v", tasks)
	}
	task := pharmacy("GET", "/tasks/"+taskID, "", "", "", 200)
	if task["ownerName"] != "Joseph T." {
		t.Fatalf("pharmacy task detail: %v", task)
	}

	// Finance reviewer (without report_reviewer) can access queue, case outcomes, post collections, costs, reversals, and settlements.
	pastStart := time.Now().UTC().Add(-2 * time.Hour).Truncate(time.Second)
	fundingTestExec(t, admin, fmt.Sprintf(`
		INSERT INTO theatre_session (facility_id,id,source_id,session_ref,room_id,surgeon_id,slot)
		VALUES (id(1),id(52),id(22),'S-PAST',id(110),id(112),tstzrange('%s'::timestamptz,'%s'::timestamptz,'[)'));
	`, pastStart.Format(time.RFC3339), pastStart.Add(4*time.Hour).Format(time.RFC3339)))
	regObs := supervisor("POST", "/sources/"+fundingTestID(22)+"/outcome-observations",
		fmt.Sprintf(`{"kind":"register","reference":"REG-1","observedAt":%q}`, observed), "", "reg-obs", 201)
	case40 := supervisor("GET", "/cases/"+fundingTestID(40), "", "", "", 200)
	regBody := fmt.Sprintf(`{"kind":"register","register":{"sourceObservationId":%q,"operationRef":"OP-1","sessionId":%q,"procedureCode":"CATARACT","side":"left","disposition":"completed","happenedAt":%q}}`,
		regObs["sourceObservationId"].(string), fundingTestID(52), pastStart.Add(15*time.Minute).Format(time.RFC3339))
	supervisor("POST", "/cases/"+fundingTestID(40)+"/outcomes", regBody, fmt.Sprintf(`"%.0f"`, case40["caseVersion"].(float64)), "reg-1", 201)

	queue := finance("GET", "/finance/queue", "", "", "", 200)
	if len(queue["register"].([]any)) != 1 {
		t.Fatalf("finance queue missing register case: %v", queue)
	}
	outcomes := finance("GET", "/cases/"+fundingTestID(40)+"/outcomes", "", "", "", 200)
	version := fmt.Sprintf(`"%.0f"`, outcomes["caseVersion"].(float64))
	today := time.Now().In(mustLocation(t, "Africa/Johannesburg")).Format(time.DateOnly)
	finObs1 := finance("POST", "/sources/"+fundingTestID(22)+"/outcome-observations",
		fmt.Sprintf(`{"kind":"finance","reference":"FIN-1","observedAt":%q}`, observed), "", "fin-obs-1", 201)
	col := finance("POST", "/cases/"+fundingTestID(40)+"/outcomes",
		fmt.Sprintf(`{"kind":"finance","finance":{"sourceObservationId":%q,"postingRef":"COL-1","kind":"collection","currency":"ZAR","amountMinor":150000,"postedOn":%q}}`,
			finObs1["sourceObservationId"].(string), today), version, "col-1", 201)
	version = fmt.Sprintf(`"%.0f"`, col["caseVersion"].(float64))
	lens := finance("POST", "/cases/"+fundingTestID(40)+"/outcomes",
		fmt.Sprintf(`{"kind":"finance","finance":{"sourceObservationId":%q,"postingRef":"LENS-1","kind":"lens","currency":"ZAR","amountMinor":25000,"postedOn":%q}}`,
			finObs1["sourceObservationId"].(string), today), version, "lens-1", 201)
	version = fmt.Sprintf(`"%.0f"`, lens["caseVersion"].(float64))
	revLens := finance("POST", "/cases/"+fundingTestID(40)+"/outcomes",
		fmt.Sprintf(`{"kind":"finance","finance":{"sourceObservationId":%q,"postingRef":"LENS-REV-1","kind":"reversal","currency":"ZAR","amountMinor":-25000,"postedOn":%q,"reversesPostingId":%q}}`,
			finObs1["sourceObservationId"].(string), today, lens["postingId"].(string)), version, "rev-lens-1", 201)
	version = fmt.Sprintf(`"%.0f"`, revLens["caseVersion"].(float64))

	// Reversing a lens cost must NOT reduce collectedMinor.
	queue = finance("GET", "/finance/queue", "", "", "", 200)
	row := queue["register"].([]any)[0].(map[string]any)
	if row["collectedMinor"] != float64(150000) || row["collections"] != float64(1) || row["settled"] != float64(0) {
		t.Fatalf("lens reversal corrupted finance queue collection summary: %v", row)
	}

	partial := finance("POST", "/cases/"+fundingTestID(40)+"/outcomes",
		fmt.Sprintf(`{"kind":"finance","finance":{"sourceObservationId":%q,"postingRef":"COL-PART","kind":"reversal","currency":"ZAR","amountMinor":-25000,"postedOn":%q,"reversesPostingId":%q}}`,
			finObs1["sourceObservationId"].(string), today, col["postingId"].(string)), version, "partial-col", 201)
	version = fmt.Sprintf(`"%.0f"`, partial["caseVersion"].(float64))
	queue = finance("GET", "/finance/queue", "", "", "", 200)
	row = queue["register"].([]any)[0].(map[string]any)
	if row["collectedMinor"] != float64(125000) || row["collections"] != float64(1) || row["settled"] != float64(0) {
		t.Fatalf("partially refunded collection lost its open balance: %v", row)
	}
	// Reversing the collection must remove it from active collections awaiting remittance.
	finance("POST", "/cases/"+fundingTestID(40)+"/outcomes",
		fmt.Sprintf(`{"kind":"finance","finance":{"sourceObservationId":%q,"postingRef":"COL-REV-1","kind":"reversal","currency":"ZAR","amountMinor":-125000,"postedOn":%q,"reversesPostingId":%q}}`,
			finObs1["sourceObservationId"].(string), today, col["postingId"].(string)), version, "rev-col-1", 201)
	queue = finance("GET", "/finance/queue", "", "", "", 200)
	row = queue["register"].([]any)[0].(map[string]any)
	if row["collectedMinor"] != float64(0) || row["collections"] != float64(0) || row["settled"] != float64(0) {
		t.Fatalf("reversed collection remained counted as unsettled: %v", row)
	}
}

func TestFundingUnbookedCaseAndReleasedWorkspace(t *testing.T) {
	admin, runtime := fundingTestDatabase(t)
	fundingTestExec(t, admin, `
		INSERT INTO person (facility_id,id) VALUES (id(1),id(32));
		INSERT INTO operative_case (facility_id,id,person_id,practice_id,clinical_owner_id,procedure_code,side,plan_ref,priority,waiting_since,waiting_list_ref)
		VALUES (id(1),id(42),id(32),id(21),id(13),'CATARACT','right','A','routine',now()-interval '5 days','W3');
		INSERT INTO booking_observation (facility_id,id,booking_id,case_id,session_id,room_id,surgeon_id,slot,listed_procedure,listed_side,disposition,source_observation_id)
		SELECT id(1),id(72),id(60),id(40),id(50),id(110),id(112),tstzrange(slot_start(0),slot_start(0)+interval '40 minutes','[)'),
		       'CATARACT','left','cancelled',id(84);
		UPDATE booking SET current_observation_id=id(72) WHERE (facility_id,id)=(id(1),id(60));
	`)
	clerk := openingTestCall(t, runtime, "clerk")

	// Unbooked case returns case facts instead of 404 when no bookingId is specified.
	unbooked := clerk("GET", "/cases/"+fundingTestID(42), "", "", "", 200)
	if unbooked["caseLabel"] != "W3" || unbooked["holdReason"] != "booking_not_current" || unbooked["bookingId"] != nil || unbooked["bookingDate"] != nil || unbooked["startsAt"] != nil {
		t.Fatalf("unbooked case facts: %v", unbooked)
	}
	// Specifying a missing bookingId still returns 404.
	clerk("GET", "/cases/"+fundingTestID(42)+"?bookingId="+fundingTestID(999), "", "", "", 404)

	// The released booking appears in the authorized release queue.
	fundingTestExec(t, admin, `
        INSERT INTO booking_observation (facility_id,id,booking_id,case_id,session_id,room_id,surgeon_id,slot,listed_procedure,listed_side,disposition,source_observation_id)
        SELECT facility_id,id(73),booking_id,case_id,session_id,room_id,surgeon_id,slot,listed_procedure,listed_side,'deferred',id(85)
        FROM booking_observation WHERE (facility_id,id)=(id(1),id(71));
        UPDATE booking SET current_observation_id=id(73) WHERE (facility_id,id)=(id(1),id(61));
        INSERT INTO staff_grant (facility_id,staff_id,capability,role_code,scope_kind,granted_by,valid_from)
        SELECT id(1),id(12),cap,'theatre_lead','facility',id(13),now()-interval '1 day' FROM unnest(ARRAY['view_case','record_release_follow_up']) AS cap`)
	booker := openingTestCall(t, runtime, "booker")
	booker("GET", "/released-bookings?cursor=bad", "", "", "", 400)
	workspace := booker("GET", "/released-bookings?limit=1", "", "", "", 200)
	released := workspace["items"].([]any)
	if len(released) != 1 {
		t.Fatalf("expected 1 released booking, got %v", released)
	}
	cursor, ok := workspace["nextCursor"].(string)
	if !ok || cursor == "" {
		t.Fatalf("expected another release after first page: %v", workspace)
	}
	next := booker("GET", "/released-bookings?cursor="+cursor+"&limit=1", "", "", "", 200)
	more := next["items"].([]any)
	if len(more) != 1 || more[0].(map[string]any)["bookingId"] != fundingTestID(61) || next["nextCursor"] != nil {
		t.Fatalf("incorrect second release page: %v", next)
	}
	rel := released[0].(map[string]any)
	if rel["bookingId"] != fundingTestID(60) || rel["caseLabel"] != "W1" || rel["disposition"] != "cancelled" ||
		rel["bookingObservationId"] != fundingTestID(72) || rel["openingState"] != nil {
		t.Fatalf("unexpected released booking summary: %v", rel)
	}
}

func mustLocation(t *testing.T, name string) *time.Location {
	t.Helper()
	loc, err := time.LoadLocation(name)
	if err != nil {
		t.Fatal(err)
	}
	return loc
}

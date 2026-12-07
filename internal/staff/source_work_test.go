package staff

import (
	"bytes"
	"crypto/sha256"
	"database/sql"
	"fmt"
	"mime/multipart"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/nyashahama/casebaton/internal/staff/core"
	"github.com/nyashahama/casebaton/internal/staff/sources"
)

func TestOpeningAssignedWork(t *testing.T) {
	admin, runtime := fundingTestDatabase(t)
	fundingTestExec(t, admin, `
		INSERT INTO staff_grant (facility_id,staff_id,capability,role_code,scope_kind,granted_by,valid_from)
		SELECT id(1),id(actor),capability,'coordinator','facility',id(13),now()
		FROM (VALUES (10),(11),(12),(13)) staff(actor)
		CROSS JOIN unnest(ARRAY['view_case','manage_task']) capability
		WHERE NOT (actor=10 AND capability='view_case');
		UPDATE work_task SET escalation_owner_id=id(13) WHERE id=id(100);
	`)
	liaison := openingTestCall(t, runtime, "liaison")
	clerk := openingTestCall(t, runtime, "clerk")
	booker := openingTestCall(t, runtime, "booker")
	if result := clerk("GET", "/tasks", "", "", "", 200); len(result["items"].([]any)) != 0 {
		t.Fatalf("clerk saw unassigned tasks: %v", result)
	}
	items := liaison("GET", "/tasks", "", "", "", 200)["items"].([]any)
	if len(items) != 2 {
		t.Fatalf("liaison did not see both assigned tasks: %v", items)
	}
	var version string
	for _, raw := range items {
		if task := raw.(map[string]any); task["taskId"] == fundingTestID(100) {
			version = fmt.Sprintf(`"%.0f"`, task["version"])
		}
	}
	taskPath := "/tasks/" + fundingTestID(100)
	liaison("GET", taskPath, "", "", "", 200)
	clerk("GET", taskPath, "", "", "", 404)
	checkAuditAccess(t, admin, 11, "read", "work_task", fundingTestID(100), "allowed")
	checkAuditAccess(t, admin, 10, "read", "work_task", fundingTestID(100), "unavailable")
	path := taskPath + "/actions"
	liaison("POST", path, `{"action":"resolve","reason":"phone review"}`, version, "cannot-clear-funding", 422)
	ack := `{"action":"acknowledge","reason":"reviewed the assigned work"}`
	clerk("POST", path, ack, version, "unassigned", 404)
	saved := liaison("POST", path, ack, version, "ack", 200)
	if saved["state"] != "in_progress" || saved["evidenceId"] != nil {
		t.Fatalf("acknowledgement changed evidence: %v", saved)
	}
	replay := liaison("POST", path, ack, version, "ack", 200)
	if replay["commandId"] != saved["commandId"] {
		t.Fatalf("lost replay result: %v", replay)
	}
	handover := fmt.Sprintf(`{"action":"handover","ownerStaffId":%q,"reason":"named daily cover"}`, fundingTestID(12))
	liaison("POST", path, handover, version, "stale", 412)
	version = fmt.Sprintf(`"%.0f"`, saved["version"])
	saved = liaison("POST", path, handover, version, "handover", 200)
	if saved["ownerStaffId"] != fundingTestID(12) || saved["state"] != "open" {
		t.Fatalf("handover was not assigned to daily cover: %v", saved)
	}
	version = fmt.Sprintf(`"%.0f"`, saved["version"])
	escalate := `{"action":"escalate","reason":"issuer unavailable"}`
	liaison("POST", path, escalate, version, "former-owner", 404)
	saved = booker("POST", path, escalate, version, "escalate", 200)
	if saved["ownerStaffId"] != fundingTestID(13) || saved["state"] != "open" {
		t.Fatalf("escalation did not route to the named escalation owner: %v", saved)
	}
}

func TestOpeningSourceReview(t *testing.T) {
	admin, runtime := fundingTestDatabase(t)
	fundingTestExec(t, admin, `
		INSERT INTO staff_grant (facility_id,staff_id,capability,role_code,scope_kind,source_id,granted_by,valid_from)
		SELECT id(1),id(actor),'review_source_identity','source_reviewer','source',id(22),id(13),now()
		FROM (VALUES (10),(12),(13)) staff(actor);
		INSERT INTO staff_grant (facility_id,staff_id,capability,role_code,scope_kind,source_id,granted_by,valid_from)
		VALUES (id(1),id(12),'import_list','list_owner','source',id(22),id(13),now());
		INSERT INTO source_entity (facility_id,id,epoch_id,entity_kind,issuer,external_key)
		VALUES (id(1),id(851),id(23),'booking','theatre','old-key'),
		       (id(1),id(852),id(23),'booking','theatre','other-key'),
		       (id(1),id(853),id(23),'case','theatre','episode'),
		       (id(1),id(854),id(23),'patient','H1','person');
		INSERT INTO identity_link_revision (facility_id,entity_id,entity_kind,revision,state,booking_id,case_id,person_id,source_observation_id,verified_by)
		VALUES (id(1),id(851),'booking',1,'verified',id(60),NULL,NULL,id(80),id(12)),
		       (id(1),id(852),'booking',1,'verified',id(61),NULL,NULL,id(81),id(12)),
		       (id(1),id(853),'case',1,'verified',NULL,id(40),NULL,id(80),id(12)),
		       (id(1),id(854),'patient',1,'verified',NULL,NULL,id(30),id(80),id(12));
	`)
	booker := openingTestCall(t, runtime, "booker")
	clerk := openingTestCall(t, runtime, "clerk")
	lead := openingTestCall(t, runtime, "supervisor")
	path := "/sources/" + fundingTestID(22)
	sourceReviewImport(t, admin, runtime, 6, "")
	clerk("GET", path+"/issues", "", "", "", 403)
	view := booker("GET", path+"/issues", "", "", "", 200)["items"].([]any)
	if len(view) != 1 || view[0].(map[string]any)["reason"] != "missing_booking" {
		t.Fatalf("missing booking was not routed to the source owner: %v", view)
	}
	issuePath := path + "/issues/" + view[0].(map[string]any)["issueId"].(string) + "/actions"
	booker("POST", issuePath, `{"action":"reconcile","sourceRef":"hospital-check-50"}`, `"1"`, "missing", 422)
	body := fmt.Sprintf(`{"action":"handover","ownerStaffId":%q,"sourceRef":"hospital-check-50"}`, fundingTestID(13))
	booker("POST", issuePath, body, `"1"`, "handover", 200)
	view = lead("GET", path+"/issues", "", "", "", 200)["items"].([]any)
	if len(view) != 1 || view[0].(map[string]any)["version"] != float64(2) || view[0].(map[string]any)["resolvedAt"] != nil {
		t.Fatalf("handover lost the hold: %v", view)
	}

	lookup := func(key string) map[string]any {
		body := fmt.Sprintf(`{"epochId":%q,"kind":"booking","issuer":"theatre","externalKey":%q}`, fundingTestID(23), key)
		return booker("POST", path+"/identity-links/lookup", body, "", "", 200)
	}
	old := lookup("old-key")
	checkAuditAccess(t, admin, 12, "read", "identity_link_revision", fundingTestID(851), "allowed")
	checkAuditAccess(t, admin, 10, "read", "source_issue", fundingTestID(22), "denied")
	if old["targetId"] != fundingTestID(60) || old["state"] != "verified" {
		t.Fatalf("old key lookup did not match the current booking: %v", old)
	}
	// A valid row with conflicting verified keys must leave the current booking intact.
	sourceReviewImport(t, admin, runtime, 7, "other-key")
	sourceIssues := booker("GET", path+"/issues", "", "", "", 200)["items"].([]any)
	if len(sourceIssues) != 1 || sourceIssues[0].(map[string]any)["reason"] != "identity_conflict" {
		t.Fatalf("conflicting links were not routed to the source owner: %v", sourceIssues)
	}
	conflict := sourceIssues[0].(map[string]any)["issueId"].(string)
	identityPath := path + "/identity-links/" + old["entityId"].(string) + "/replacements"
	submit := func(key string) string {
		return fmt.Sprintf(`{"epochId":%q,"externalKey":%q,"sourceRef":"hospital-correction-851","observedAt":%q}`,
			fundingTestID(23), key, time.Now().UTC().Add(-time.Minute).Truncate(time.Second).Format(time.RFC3339))
	}
	clerk("POST", identityPath, submit("replacement"), `"1"`, "unauthorised", 403)
	booker("POST", identityPath, submit("other-key"), `"1"`, "ambiguous", 409)
	booker("POST", identityPath, submit("replacement"), `"2"`, "stale", 412)
	saved := booker("POST", identityPath, submit("replacement"), `"1"`, "replacement", 200)
	if saved["targetId"] != fundingTestID(60) || saved["previousRevision"] != float64(2) {
		t.Fatalf("replacement failed to preserve the local booking: %v", saved)
	}
	var oldState, linked, current string
	err := admin.QueryRowContext(t.Context(), `
		SELECT old.state,new.booking_id,b.current_observation_id
		FROM casebaton.identity_link_revision old
		JOIN casebaton.identity_link_revision new ON (new.facility_id,new.entity_id,new.revision)=(old.facility_id,$1,1)
		JOIN casebaton.booking b ON (b.facility_id,b.id)=(new.facility_id,new.booking_id)
		WHERE (old.facility_id,old.entity_id,old.revision)=($2,$3,2)
	`, saved["entityId"], fundingTestID(1), fundingTestID(851)).Scan(&oldState, &linked, &current)
	if err != nil || oldState != "retracted" || linked != fundingTestID(60) || current != fundingTestID(70) {
		t.Fatalf("wrong replacement history or booking disposition: %s %s %s %v", oldState, linked, current, err)
	}

	sourceReviewImport(t, admin, runtime, 8, "replacement")
	reconcile := `{"action":"reconcile","sourceRef":"hospital-export-8"}`
	result := lead("POST", issuePath, reconcile, `"2"`, "reconciled", 200)
	if result["resolved"] != true {
		t.Fatalf("fresh published booking did not release the missing-row hold: %v", result)
	}
	booker("POST", path+"/issues/"+conflict+"/actions", reconcile, `"1"`, "conflict-resolved", 200)
	var revision int
	if err := admin.QueryRowContext(t.Context(), `
		SELECT batch.revision FROM casebaton.booking b JOIN casebaton.booking_observation ob
		  ON (ob.facility_id,ob.id)=(b.facility_id,b.current_observation_id)
		JOIN casebaton.roster_import batch ON (batch.facility_id,batch.id)=(ob.facility_id,ob.import_id)
		WHERE (b.facility_id,b.id)=($1,$2)
	`, fundingTestID(1), fundingTestID(60)).Scan(&revision); err != nil || revision != 8 {
		t.Fatalf("corrected list did not publish on the original booking: revision %d, %v", revision, err)
	}
}

// Use the same importer and worker as the signed-in upload to exercise real identity resolution.
func sourceReviewImport(t *testing.T, admin, runtime *sql.DB, revision int, bookingKey string, sides ...string) {
	t.Helper()
	var start, end time.Time
	if err := admin.QueryRowContext(t.Context(), `
		SELECT lower(slot),upper(slot) FROM casebaton.theatre_session WHERE (facility_id,id)=($1,$2)
	`, fundingTestID(1), fundingTestID(50)).Scan(&start, &end); err != nil {
		t.Fatal(err)
	}
	roster := strings.Join(sources.ImportCSVHeader, ",") + "\n"
	rowCount := 0
	if bookingKey != "" {
		side := "left"
		if len(sides) > 0 {
			side = sides[0]
		}
		roster += fmt.Sprintf("%s,episode,H1,person,R1,DR4,%s,%s,CATARACT,%s,booked\n",
			bookingKey, start.UTC().Format(time.RFC3339), start.UTC().Add(40*time.Minute).Format(time.RFC3339), side)
		rowCount = 1
	}
	observedAt := time.Now().UTC().Truncate(time.Microsecond)
	manifest := fmt.Sprintf(`{"schemaVersion":1,"kind":"full","facilityId":"F1","source":"theatre","epoch":"E1","sessionId":"S11",
		"fileId":"source-review-%d","revision":%d,"windowStart":%q,"windowEnd":%q,"extractedAt":%q,"rowCount":%d,"sha256":"%x"}`,
		revision, revision, start.UTC().Format(time.RFC3339), end.UTC().Format(time.RFC3339),
		observedAt.Format(time.RFC3339Nano), rowCount, sha256.Sum256([]byte(roster)))
	var body bytes.Buffer
	writer := multipart.NewWriter(&body)
	if err := writer.WriteField("manifest", manifest); err != nil {
		t.Fatal(err)
	}
	if err := writer.WriteField("roster", roster); err != nil {
		t.Fatal(err)
	}
	if err := writer.Close(); err != nil {
		t.Fatal(err)
	}
	a := core.Actor{FacilityID: fundingTestID(1), FacilityCode: "F1", StaffID: fundingTestID(12)}
	tx, err := core.BeginFacility(t.Context(), runtime, a.FacilityID)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback()
	req := httptest.NewRequest("POST", "/v1/facilities/F1/imports", &body).WithContext(t.Context())
	req.Header.Set("Content-Type", writer.FormDataContentType())
	req.Header.Set("Idempotency-Key", fmt.Sprintf("source-review-%d", revision))
	reply, err := sources.ImportList(req, tx, a)
	if err != nil || reply.Status != 202 {
		t.Fatalf("import: %v %v", reply, err)
	}
	if err := tx.Commit(); err != nil {
		t.Fatal(err)
	}
	if worked, err := sources.ProcessNextImport(t.Context(), runtime, a.FacilityID); !worked || err != nil {
		t.Fatalf("worker: %t %v", worked, err)
	}
}

func TestOpeningRecordsReadinessEvidence(t *testing.T) {
	admin, runtime := fundingTestDatabase(t)
	seedCandidateOpening(t, admin)
	fundingTestExec(t, admin, `
		INSERT INTO site_policy (facility_id,id,revision,effective_from,approved_by,rules)
		VALUES (id(1),id(820),2,now(),id(13),'{"offerWindowMinutes":30,"readinessIssuers":{"clinical":["theatre"],"anaesthesia":["theatre"],"resources":["theatre"]},"candidateReview":{
		  "priorityOrder":["routine"],
		  "requirements":[{"kind":"clinical","maxAgeHours":24},{"kind":"anaesthesia","maxAgeHours":24},{"kind":"resources","maxAgeHours":24}]
		}}');
		INSERT INTO funding_authority (facility_id,policy_id,source_id,issuer,max_age)
		SELECT facility_id,id(820),source_id,issuer,max_age FROM funding_authority WHERE policy_id=id(20);
		UPDATE site_control SET policy_id=id(820),offers_enabled=true WHERE facility_id=id(1);
		INSERT INTO reserve_permission (facility_id,case_id,id,version,decision,respondent_ref,authority_ref,channel,verified_channel_ref,captured_by_staff_id)
		VALUES (id(1),id(41),id(821),1,'opted_in','patient','checked','phone','verified-phone',id(10));
		INSERT INTO staff_grant (facility_id,staff_id,capability,role_code,scope_kind,granted_by,valid_from)
		SELECT id(1),id(10),capability,'coordinator','facility',id(13),now()
		FROM unnest(ARRAY['review_opening_candidates','create_offer','manage_task','verify_clinical','verify_anaesthesia','verify_resources']) capability;
	`)
	clerk := openingTestCall(t, runtime, "clerk")
	liaison := openingTestCall(t, runtime, "liaison")
	path := "/cases/" + fundingTestID(41)
	opening := fundingTestID(805)
	target := liaison("GET", path+"?openingId="+opening, "", "", "", 200)
	day := target["bookingDate"].(string)
	when := time.Now().UTC().Add(-time.Minute).Format(time.RFC3339)
	version := fmt.Sprintf(`"%.0f"`, target["caseVersion"])
	funding := fmt.Sprintf(`{"kind":"funding","openingId":%q,"openingVersion":1,"status":"approved","issuer":"SCHEME","sourceRef":"COVER","observedAt":%q,
		"scope":{"facilityId":"F1","providerId":"DR4","procedure":"CATARACT","side":"left","planId":"A","validFrom":%q,"validThrough":%q}}`, opening, when, day, day)
	saved := liaison("POST", path+"/evidence", funding, version, "funding", 200)
	version = fmt.Sprintf(`"%.0f"`, saved["caseVersion"])
	proof := func(kind, status, side string) string {
		return fmt.Sprintf(`{"kind":%q,"openingId":%q,"openingVersion":1,"status":%q,"issuer":"theatre","sourceRef":"hospital-check","observedAt":%q,
			"scope":{"facilityId":"F1","providerId":"DR4","procedure":"CATARACT","side":%q,"validFrom":%q,"validThrough":%q}}`, kind, opening, status, when, side, day, day)
	}
	liaison("POST", path+"/evidence", proof("clinical", "verified", "left"), version, "not-clinical", 403)
	clerk("POST", path+"/evidence", proof("clinical", "verified", "right"), version, "wrong-side", 422)
	stale := version
	for _, kind := range []string{"clinical", "anaesthesia", "resources"} {
		previousVersion := saved["caseVersion"].(float64)
		saved = clerk("POST", path+"/evidence", proof(kind, "verified", "left"), version, kind, 200)
		if saved["taskState"] != "resolved" || saved["evidenceId"] == nil {
			t.Fatalf("verified %s evidence did not close the scoped task: %v", kind, saved)
		}
		if saved["caseVersion"] != previousVersion+1 {
			t.Fatalf("one %s decision advanced the case from %.0f to %v", kind, previousVersion, saved["caseVersion"])
		}
		version = fmt.Sprintf(`"%.0f"`, saved["caseVersion"])
	}
	list := "/openings/" + opening + "/candidates"
	row := clerk("GET", list, "", "", "", 200)["items"].([]any)[0].(map[string]any)
	if row["eligible"] != true {
		t.Fatalf("scoped evidence did not reach offer eligibility: %v", row)
	}
	withdrawal := proof("clinical", "withdrawn", "left")
	clerk("POST", path+"/evidence", withdrawal, stale, "stale", 412)
	row = clerk("GET", list, "", "", "", 200)["items"].([]any)[0].(map[string]any)
	if row["eligible"] != true {
		t.Fatalf("stale save changed evidence or task: %v", row)
	}
	saved = clerk("POST", path+"/evidence", withdrawal, version, "withdraw", 200)
	row = clerk("GET", list, "", "", "", 200)["items"].([]any)[0].(map[string]any)
	if row["eligible"] != false || saved["taskState"] != "open" {
		t.Fatalf("adverse evidence failed to reopen the check: %v %v", row, saved)
	}
	version = fmt.Sprintf(`"%.0f"`, saved["caseVersion"])
	clerk("POST", path+"/evidence", proof("clinical", "verified", "left"), version, "recheck", 200)
	offerPath, offerBody, offerVersion := offerTestInput(t, runtime)
	offer := clerk("POST", offerPath, offerBody, offerVersion, "offer", 201)
	if offer["state"] != "open" {
		t.Fatalf("API-recorded evidence did not support an offer: %v", offer)
	}
	bookingID := fundingTestID(61)
	booking := clerk("GET", path+"?bookingId="+bookingID, "", "", "", 200)
	bookingDay := booking["bookingDate"].(string)
	bookingProof := strings.Replace(proof("clinical", "verified", "left"), day, bookingDay, -1)
	bookingProof = strings.Replace(bookingProof, fmt.Sprintf(`"openingId":%q,"openingVersion":1`, opening),
		fmt.Sprintf(`"bookingId":%q`, bookingID), 1)
	version = fmt.Sprintf(`"%.0f"`, booking["caseVersion"])
	bookingSave := clerk("POST", path+"/evidence", bookingProof, version, "verified-booking", 200)
	taskPath := "/tasks/" + bookingSave["taskId"].(string)
	baseline := clerk("GET", taskPath, "", "", "", 200)
	if baseline["state"] != "resolved" || baseline["evidenceId"] != bookingSave["evidenceId"] {
		t.Fatalf("booking proof did not resolve its own task: %v", baseline)
	}
	resources := strings.Replace(bookingProof, `"kind":"clinical"`, `"kind":"resources"`, 1)
	savedResources := clerk("POST", path+"/evidence", resources, fmt.Sprintf(`"%.0f"`, bookingSave["caseVersion"]), "room-equipment", 200)
	resourcePath := "/tasks/" + savedResources["taskId"].(string)
	fundingTestExec(t, admin, `
		INSERT INTO booking_observation (facility_id,id,booking_id,case_id,session_id,source_observation_id,room_id,surgeon_id,
		    slot,listed_procedure,listed_side,disposition)
		SELECT facility_id,id(898),booking_id,case_id,session_id,source_observation_id,id(111),surgeon_id,slot,listed_procedure,listed_side,disposition
		FROM booking_observation WHERE booking_observation.id=id(71);
		UPDATE booking SET current_observation_id=id(898) WHERE booking.id=id(61);
	`)
	roomCheck := clerk("GET", resourcePath, "", "", "", 200)
	if roomCheck["state"] != "open" || roomCheck["evidenceId"] != nil {
		t.Errorf("equipment verified for the previous room still resolved the task: %v", roomCheck)
	}
	fundingTestExec(t, admin, `
		INSERT INTO booking_observation (facility_id,id,booking_id,case_id,session_id,source_observation_id,room_id,surgeon_id,
		    slot,listed_procedure,listed_side,disposition)
		SELECT facility_id,id(899),booking_id,case_id,session_id,source_observation_id,room_id,id(113),
		    tstzrange(lower(slot)+interval '1 hour', upper(slot)+interval '1 hour','[)'),listed_procedure,listed_side,disposition
		FROM booking_observation WHERE booking_observation.id=id(71);
		UPDATE booking SET current_observation_id=id(899) WHERE booking.id=id(61);
	`)
	changed := clerk("GET", taskPath, "", "", "", 200)
	if changed["state"] != "open" || changed["evidenceId"] != nil || changed["version"] != baseline["version"].(float64)+1 {
		t.Fatalf("new provider did not reopen the booking check: %v", changed)
	}
	from, err := time.Parse(time.RFC3339, booking["startsAt"].(string))
	if err != nil {
		t.Fatal(err)
	}
	for _, check := range []map[string]any{changed, clerk("GET", resourcePath, "", "", "", 200)} {
		due, err := time.Parse(time.RFC3339, check["dueAt"].(string))
		if err != nil || !due.Equal(from.Add(time.Hour)) {
			t.Errorf("%s task still due at %v after the booking moved: %v", check["kind"], check["dueAt"], err)
		}
	}
	version = fmt.Sprintf(`"%.0f"`, bookingSave["caseVersion"])
	clerk("POST", path+"/evidence", bookingProof, version, "old-provider-and-version", 412)
	booking = clerk("GET", path+"?bookingId="+bookingID, "", "", "", 200)
	version = fmt.Sprintf(`"%.0f"`, booking["caseVersion"])
	clerk("POST", path+"/evidence", bookingProof, version, "old-provider", 422)
	unchanged := clerk("GET", taskPath, "", "", "", 200)
	if unchanged["version"] != changed["version"] {
		t.Fatalf("rejected old provider save changed the task revision: %v", unchanged)
	}

}

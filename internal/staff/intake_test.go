package staff

import (
	"bytes"
	"crypto/sha256"
	"database/sql"
	"encoding/json"
	"fmt"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"testing/fstest"
	"time"

	"github.com/nyashahama/casebaton/internal/staff/sources"
)

func TestOpeningVerifiedIntake(t *testing.T) {
	admin, runtime := fundingTestDatabase(t)
	seedOfferCandidate(t, admin)
	fundingTestExec(t, admin, `
		INSERT INTO staff_grant (facility_id,staff_id,capability,role_code,scope_kind,source_id,granted_by,valid_from)
		SELECT id(1),id(10),capability,'clerk','source',id(22),id(13),now()
		FROM unnest(ARRAY['register_intake_session','register_intake_case','record_waiting_observation','register_booking_identity','import_list','link_existing_intake_identity']) capability;
		INSERT INTO staff_grant (facility_id,staff_id,capability,role_code,scope_kind,granted_by,valid_from)
		VALUES (id(1),id(10),'record_reserve_permission','clerk','facility',id(13),now());
		INSERT INTO staff_grant (facility_id,staff_id,capability,role_code,scope_kind,practice_id,granted_by,valid_from)
		VALUES (id(1),id(11),'verify_funding','funding_liaison','practice',id(21),id(13),now()),
		       (id(1),id(11),'manage_task','funding_liaison','practice',id(21),id(13),now()),
		       (id(1),id(13),'view_case','clinician','practice',id(21),id(13),now()),
		       (id(1),id(13),'manage_task','clinician','practice',id(21),id(13),now()),
		       (id(1),id(13),'verify_clinical','clinician','practice',id(21),id(13),now());
	`)
	clerk := staffTestRequest(t, runtime, "clerk")
	liaison := staffTestRequest(t, runtime, "liaison")
	source := "/sources/" + fundingTestID(22)
	epoch := fundingTestID(23)
	var start time.Time
	if err := admin.QueryRow("SELECT fixture.slot_start(4)").Scan(&start); err != nil {
		t.Fatal(err)
	}
	observed := time.Now().UTC().Add(-time.Minute).Truncate(time.Second)
	check := func(out *httptest.ResponseRecorder, status int) map[string]any {
		t.Helper()
		return checkIntakeReply(t, out, status)
	}

	session := func(windowEnd time.Time) string {
		return fmt.Sprintf(`{"epochId":%q,"sessionRef":"S15","roomRef":"R1","surgeonRef":"DR4","startsAt":%q,"endsAt":%q,"reference":"official-session","observedAt":%q}`,
			epoch, start.Format(time.RFC3339), windowEnd.Format(time.RFC3339), observed.Format(time.RFC3339))
	}
	sessionBody := session(start.Add(4 * time.Hour))
	check(liaison("POST", source+"/sessions", sessionBody, "", "session", ""), 403)
	created := check(clerk("POST", source+"/sessions", sessionBody, "", "session", ""), 201)
	again := check(clerk("POST", source+"/sessions", sessionBody, "", "session", ""), 201)
	if created["sessionId"] == nil || created["commandId"] != again["commandId"] {
		t.Fatalf("session missing or replay changed result: %v %v", created, again)
	}
	check(clerk("POST", source+"/sessions", session(start.Add(5*time.Hour)), "", "session", ""), 409)
	check(clerk("POST", source+"/sessions", session(start.Add(5*time.Hour)), "", "other-session", ""), 409)

	caseBody := func(patient, caseRef, waitRef string, optional string) string {
		return fmt.Sprintf(`{"epochId":%q,"patientIssuer":"H1","patientId":%q,"caseRef":%q,"practiceId":%q,
			"clinicalOwnerId":%q,"fundingLiaisonId":%q,"procedureCode":"CATARACT","side":"left","planRef":"A",
			"priority":"routine","waitingSince":%q,"waitingListRef":%q,"reference":"official-case/%s","observedAt":%q%s}`,
			epoch, patient, caseRef, fundingTestID(21), fundingTestID(13), fundingTestID(11),
			observed.Add(-7*24*time.Hour).Format(time.RFC3339), waitRef, caseRef, observed.Format(time.RFC3339), optional)
	}
	bookedBody := caseBody("NEW-BOOKED-PATIENT", "NEW-BOOKED-CASE", "W-BOOKED", "")
	booked := check(clerk("POST", source+"/cases", bookedBody, "", "new-booked", ""), 201)
	repeat := check(clerk("GET", "/command-receipt", "", "", "new-booked", "register_intake_case"), 200)
	if booked["caseId"] == nil || booked["commandId"] != repeat["commandId"] || booked["sourceObservationId"] == nil {
		t.Fatalf("case missing or receipt lost evidence: %v %v", booked, repeat)
	}
	bookedID := booked["caseId"].(string)
	personID := booked["personId"].(string)
	casePath := "/cases/" + bookedID
	if detail := check(liaison("GET", casePath, "", "", "", ""), 200); detail["work"] != nil {
		t.Fatalf("standard case detail disclosed assignment details: %v", detail)
	}
	check(liaison("GET", casePath+"?includeWork=true", "", "", "", ""), 403)
	check(clerk("GET", casePath+"?includeWork=false", "", "", "", ""), 400)
	work := check(clerk("GET", casePath+"?includeWork=true", "", "", "", ""), 200)["work"].(map[string]any)
	assignments := work["assignments"].([]any)
	if work["hasTasks"] != false || len(assignments) != 2 ||
		assignments[0].(map[string]any)["duty"] != "clinical" || assignments[1].(map[string]any)["duty"] != "funding" {
		t.Fatalf("intake did not expose the saved assignments separately from tasks: %v", work)
	}
	bookingPath := source + "/cases/" + bookedID + "/booking-identities"
	check(clerk("POST", source+"/cases", bookedBody, "", "duplicate-case", ""), 409)
	check(clerk("POST", source+"/cases", caseBody("WRONG-PATIENT", "NEW-BOOKED-CASE", "W-WRONG", ""), "", "wrong-case", ""), 409)
	ambiguous := caseBody("NEW-BOOKED-PATIENT", "POSSIBLE-DUPLICATE", "W-DIFFERENT", `,"existingPersonId":"`+personID+`"`)
	check(clerk("POST", source+"/cases", ambiguous, "", "ambiguous-case", ""), 409)

	bookingBody := func(caseRef, bookingRef string) string {
		return fmt.Sprintf(`{"epochId":%q,"caseRef":%q,"bookingRef":%q,"reference":"official-booking/%s","observedAt":%q}`,
			epoch, caseRef, bookingRef, bookingRef, observed.Format(time.RFC3339))
	}
	check(clerk("POST", bookingPath, bookingBody("WRONG-CASE", "B-WRONG"), `"1"`, "wrong-booking", ""), 409)
	booking := check(clerk("POST", bookingPath, bookingBody("NEW-BOOKED-CASE", "B-NEW"), `"1"`, "new-booking", ""), 201)
	check(clerk("POST", bookingPath, bookingBody("NEW-BOOKED-CASE", "B-NEW"), `"1"`, "duplicate-booking", ""), 409)
	waiting := check(clerk("POST", source+"/cases", caseBody("NEW-WAITING-PATIENT", "NEW-WAITING-CASE", "W-WAITING", ""), "", "new-waiting", ""), 201)
	waitingID := waiting["caseId"].(string)
	permission := check(clerk("POST", "/cases/"+waitingID+"/reserve-permissions",
		`{"decision":"opted_in","respondentRef":"patient","authorityRef":"hospital-check","channel":"phone","verifiedChannelRef":"verified-hospital-record"}`,
		`"1"`, "waiting-consent", ""), 201)
	waitingVersion := fmt.Sprintf(`"%.0f"`, permission["caseVersion"])
	waitingCandidate := func() map[string]any {
		t.Helper()
		page := check(clerk("GET", "/openings/"+fundingTestID(805)+"/candidates", "", "", "", ""), 200)
		for _, value := range page["items"].([]any) {
			candidate := value.(map[string]any)
			if candidate["caseId"] == waitingID {
				return candidate
			}
		}
		t.Fatalf("opted-in case missing from candidate review: %v", page)
		return nil
	}
	if before := waitingCandidate(); before["originObservationId"] != nil || !strings.Contains(fmt.Sprint(before["blockers"]), "origin_unverified") {
		t.Fatalf("a case without waiting evidence obtained an offer origin: %v", before)
	}
	waitingPath := source + "/cases/" + waitingID + "/waiting-observations"
	waitProof := func(ref string, checked time.Time) string {
		return fmt.Sprintf(`{"epochId":%q,"caseRef":"NEW-WAITING-CASE","waitingListRef":%q,"reference":"official-waiting/W-WAITING","observedAt":%q}`,
			epoch, ref, checked.Format(time.RFC3339))
	}
	check(clerk("POST", waitingPath, waitProof("W-OTHER", observed), waitingVersion, "wrong-waiting", ""), 409)
	check(clerk("POST", waitingPath, waitProof("W-WAITING", observed.Add(-72*time.Hour)), waitingVersion, "stale-waiting", ""), 422)
	firstCheck := check(clerk("POST", waitingPath, waitProof("W-WAITING", observed), waitingVersion, "waiting-first", ""), 201)
	nextCheck := check(clerk("POST", waitingPath, waitProof("W-WAITING", observed.Add(time.Second)), waitingVersion, "waiting-next", ""), 201)
	if firstCheck["endpointId"] == nil || firstCheck["endpointId"] == nextCheck["endpointId"] {
		t.Fatalf("waiting-list review did not append new evidence: %v %v", firstCheck, nextCheck)
	}
	check(clerk("POST", waitingPath, waitProof("W-WAITING", observed), waitingVersion, "waiting-older", ""), 409)
	if after := waitingCandidate(); after["originObservationId"] != nextCheck["endpointId"] || strings.Contains(fmt.Sprint(after["blockers"]), "origin_unverified") {
		t.Fatalf("candidate review did not use the refreshed waiting origin: %v", after)
	}
	check(clerk("POST", bookingPath, bookingBody("NEW-BOOKED-CASE", "B-STALE"), `"9"`, "booking-stale", ""), 412)
	check(clerk("POST", source+"/cases/"+waitingID+"/booking-identities", bookingBody("NEW-WAITING-CASE", "B-NEW"), waitingVersion, "identity-conflict", ""), 409)
	placement := check(clerk("POST", source+"/cases/"+waitingID+"/booking-identities", bookingBody("NEW-WAITING-CASE", "B-FIRST"), waitingVersion, "first-booking", ""), 201)
	if booking["bookingId"] == nil || placement["bookingId"] == booking["bookingId"] {
		t.Fatalf("booking identity missing or points to a different case: %v %v", booking, placement)
	}
	upload := intakeTestUploader(t, runtime)
	importID := upload("S15", 1, start, observed, fmt.Sprintf(
		"B-NEW,NEW-BOOKED-CASE,H1,NEW-BOOKED-PATIENT,R1,DR4,%s,%s,CATARACT,left,booked",
		start.Format(time.RFC3339), start.Add(40*time.Minute).Format(time.RFC3339)))
	publication := check(clerk("GET", "/imports/"+importID, "", "", "", ""), 200)
	if publication["state"] != "published" {
		t.Fatalf("new booked case did not publish: %v", publication)
	}
	work = check(clerk("GET", casePath+"?includeWork=true", "", "", "", ""), 200)["work"].(map[string]any)
	if work["hasTasks"] != true {
		t.Fatalf("published booking did not have tasks: %v", work)
	}
	worklist := check(liaison("GET", "/worklist?sessionId=S15", "", "", "", ""), 200)
	items := worklist["items"].([]any)
	if len(items) != 1 || items[0].(map[string]any)["bookingId"] != booking["bookingId"] {
		t.Fatalf("published booking did not produce the liaison's work: %v", worklist)
	}
	tasks := check(liaison("GET", "/tasks", "", "", "", ""), 200)
	if !strings.Contains(fmt.Sprint(tasks["items"]), bookedID) || strings.Contains(fmt.Sprint(tasks["items"]), waitingID) {
		t.Fatalf("liaison work mixed the booked and waiting cases: %v", tasks)
	}
	bookingVersion := fmt.Sprintf(`"%.0f"`, items[0].(map[string]any)["caseVersion"])
	bookedWaitingProof := strings.NewReplacer("NEW-WAITING-CASE", "NEW-BOOKED-CASE", "W-WAITING", "W-BOOKED").Replace(
		waitProof("W-WAITING", observed.Add(time.Second)))
	check(clerk("POST", source+"/cases/"+bookedID+"/waiting-observations", bookedWaitingProof, bookingVersion, "cannot-use-booked-as-waiting", ""), 409)

	fundingTestExec(t, admin, `UPDATE staff_grant SET revoked_at=clock_timestamp(),revoked_by=id(13)
	    WHERE staff_id=id(10) AND capability='register_intake_case'`)
	check(clerk("GET", "/command-receipt", "", "", "new-booked", "register_intake_case"), 403)
	check(clerk("POST", source+"/cases", bookedBody, "", "new-booked", ""), 403)

}

func checkIntakeReply(t *testing.T, out *httptest.ResponseRecorder, status int) map[string]any {
	t.Helper()
	if out.Code != status {
		t.Fatalf("wanted %d, got %d: %s", status, out.Code, out.Body)
	}
	var body map[string]any
	if err := json.Unmarshal(out.Body.Bytes(), &body); err != nil {
		t.Fatal(err)
	}
	return body
}

func intakeTestUploader(t *testing.T, runtime *sql.DB) func(string, int, time.Time, time.Time, string) string {
	t.Helper()
	site := Site{FacilityID: fundingTestID(1), FacilityCode: "F1", Accounts: testStaffAccounts("clerk")}
	send := staffHTTPTestClient(t, Handler(runtime, site, fstest.MapFS{}))
	cookie := signInTestStaff(t, send, "clerk", site.Accounts["clerk"])
	return func(session string, revision int, start, observed time.Time, row string) string {
		t.Helper()
		roster := strings.Join(sources.ImportCSVHeader, ",") + "\n" + row + "\n"
		manifest := fmt.Sprintf(`{"schemaVersion":1,"kind":"full","facilityId":"F1","source":"theatre","epoch":"E1","sessionId":%q,
		    "fileId":%q,"revision":%d,"windowStart":%q,"windowEnd":%q,"extractedAt":%q,"rowCount":1,"sha256":"%x"}`,
			session, fmt.Sprintf("%s-%d", session, revision), revision, start.Format(time.RFC3339), start.Add(4*time.Hour).Format(time.RFC3339),
			observed.Format(time.RFC3339Nano), sha256.Sum256([]byte(roster)))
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
		r := httptest.NewRequest(http.MethodPost, "http://localhost/v1/facilities/F1/imports", &body)
		r.Header.Set("Content-Type", writer.FormDataContentType())
		r.Header.Set("Idempotency-Key", fmt.Sprintf("upload-%s-%d", session, revision))
		r.Header.Set("X-CSRF-Token", csrfToken(cookie.Value))
		r.AddCookie(cookie)
		receipt := checkIntakeReply(t, send(r), 202)
		if ok, err := sources.ProcessNextImport(t.Context(), runtime, fundingTestID(1)); !ok || err != nil {
			t.Fatalf("process upload: %t %v", ok, err)
		}
		return receipt["importId"].(string)
	}
}

func TestOpeningNewDestinationReadback(t *testing.T) {
	admin, runtime := fundingTestDatabase(t)
	reconcilePath := submittedMoveForReadback(t, admin, runtime)
	movePath := strings.TrimSuffix(reconcilePath, "/reconciliations")
	fundingTestExec(t, admin, `
		INSERT INTO staff_grant (facility_id,staff_id,capability,role_code,scope_kind,source_id,granted_by,valid_from)
		SELECT id(1),id(10),capability,'clerk','source',id(22),id(13),now()
		FROM unnest(ARRAY['register_intake_case','register_booking_identity','import_list']) capability;
		-- The origin booking already exists on the hospital roster.
		INSERT INTO source_entity (facility_id,id,epoch_id,entity_kind,issuer,external_key)
		VALUES (id(1),id(900),id(23),'booking','theatre','B-ORIGINAL');
		INSERT INTO identity_link_revision (facility_id,entity_id,entity_kind,revision,state,booking_id,source_observation_id,verified_by)
		VALUES (id(1),id(900),'booking',1,'verified',id(61),id(81),id(12));
	`)
	source := "/sources/" + fundingTestID(22)
	epoch, caseID := fundingTestID(23), fundingTestID(41)
	clerk := staffTestRequest(t, runtime, "clerk")
	booker := staffTestRequest(t, runtime, "booker")
	move := checkIntakeReply(t, booker("GET", movePath, "", "", "", ""), 200)
	var waitingSince, destinationStart, originStart, observed time.Time
	if err := admin.QueryRow(`SELECT waiting_since, fixture.slot_start(0),fixture.slot_start(2),clock_timestamp()
	    FROM casebaton.operative_case WHERE id=fixture.id(41)`).Scan(&waitingSince, &destinationStart, &originStart, &observed); err != nil {
		t.Fatal(err)
	}
	link := fmt.Sprintf(`{"epochId":%q,"patientIssuer":"H1","patientId":"P-EXISTING","caseRef":"C-EXISTING",
		"existingPersonId":%q,"existingCaseId":%q,"practiceId":%q,"clinicalOwnerId":%q,"fundingLiaisonId":%q,
		"procedureCode":"CATARACT","side":"left","planRef":"A","priority":"routine","waitingSince":%q,"waitingListRef":"W2",
		"reference":"official-case/C-EXISTING","observedAt":%q}`,
		epoch, fundingTestID(31), caseID, fundingTestID(21), fundingTestID(13), fundingTestID(11),
		waitingSince.UTC().Format(time.RFC3339Nano), observed.UTC().Format(time.RFC3339Nano))
	checkIntakeReply(t, clerk("POST", source+"/cases", link, "", "link-without-grant", ""), 403)
	fundingTestExec(t, admin, `
		INSERT INTO staff_grant (facility_id,staff_id,capability,role_code,scope_kind,source_id,granted_by,valid_from)
		VALUES (id(1),id(10),'link_existing_intake_identity','clerk','source',id(22),id(13),now());
	`)
	wrongSide := strings.Replace(link, `"side":"left"`, `"side":"right"`, 1)
	checkIntakeReply(t, clerk("POST", source+"/cases", wrongSide, "", "link-wrong-side", ""), 409)
	registered := checkIntakeReply(t, clerk("POST", source+"/cases", link, "", "verify-existing", ""), 201)
	if registered["caseId"] != caseID || registered["personId"] != fundingTestID(31) {
		t.Fatalf("verified link changed the underlying case or person: %v", registered)
	}
	version := fmt.Sprintf(`"%.0f"`, registered["caseVersion"])
	booking := fmt.Sprintf(`{"epochId":%q,"caseRef":"C-EXISTING","bookingRef":"B-NEW-DESTINATION",
	    "reference":"official-booking/B-NEW-DESTINATION","observedAt":%q}`, epoch, observed.UTC().Format(time.RFC3339Nano))
	destination := checkIntakeReply(t, clerk("POST", source+"/cases/"+caseID+"/booking-identities", booking, version, "new-destination", ""), 201)
	if destination["bookingId"] == fundingTestID(61) {
		t.Fatalf("changed official appointment lost its own identity: %v", destination)
	}
	upload := intakeTestUploader(t, runtime)
	originImport := upload("S13", 1, originStart, observed, fmt.Sprintf(
		"B-ORIGINAL,C-EXISTING,H1,P-EXISTING,R1,DR4,%s,%s,CATARACT,left,cancelled",
		originStart.Format(time.RFC3339), originStart.Add(40*time.Minute).Format(time.RFC3339)))
	destinationImport := upload("S11", 1, destinationStart, observed, fmt.Sprintf(
		"B-NEW-DESTINATION,C-EXISTING,H1,P-EXISTING,R1,DR4,%s,%s,CATARACT,left,booked",
		destinationStart.Format(time.RFC3339), destinationStart.Add(40*time.Minute).Format(time.RFC3339)))
	for _, id := range []string{originImport, destinationImport} {
		publication := checkIntakeReply(t, clerk("GET", "/imports/"+id, "", "", "", ""), 200)
		if publication["state"] != "published" {
			t.Fatalf("list rejected: %v", publication)
		}
	}
	current := checkIntakeReply(t, booker("GET", movePath, "", "", "", ""), 200)
	var originObservation, destinationObservation string
	for _, row := range current["bookingObservations"].([]any) {
		observed := row.(map[string]any)
		switch observed["bookingId"] {
		case fundingTestID(61):
			if observed["disposition"] == "cancelled" {
				originObservation, _ = observed["bookingObservationId"].(string)
			}
		case destination["bookingId"]:
			if observed["disposition"] == "booked" {
				destinationObservation, _ = observed["bookingObservationId"].(string)
			}
		}
	}
	if originObservation == "" || destinationObservation == "" {
		t.Fatalf("current move did not show both newly published observations: %v", current)
	}
	readbackTime := time.Now().UTC().Format(time.RFC3339Nano)
	readback := fmt.Sprintf(`{"outcome":"confirmed","finalityRef":"official-move-final",
	    "origin":{"disposition":"released","reference":"official-origin","observedAt":%q,"bookingObservationId":%q},
	    "destination":{"disposition":"booked","reference":"official-destination","observedAt":%q,"bookingObservationId":%q}}`,
		readbackTime, originObservation, readbackTime, destinationObservation)
	result := checkIntakeReply(t, booker("POST", reconcilePath, readback, fmt.Sprintf(`"%.0f"`, move["version"]), "confirm-new-destination", ""), 201)
	if result["state"] != "confirmed" {
		t.Fatalf("fresh readback could not confirm changed destination ID: %v", result)
	}
	assertMoveClaims(t, admin, 0, 0)
}

func TestOpeningIntakeRequiresQualifiedAssignees(t *testing.T) {
	admin, runtime := fundingTestDatabase(t)
	fundingTestExec(t, admin, `
		INSERT INTO staff_grant (facility_id,staff_id,capability,role_code,scope_kind,source_id,granted_by,valid_from)
		VALUES (id(1),id(10),'register_intake_case','clerk','source',id(22),id(13),now());
		INSERT INTO staff_grant (facility_id,staff_id,capability,role_code,scope_kind,practice_id,granted_by,valid_from)
		SELECT id(1),id(actor),capability,role,'practice',id(21),id(13),now()
		FROM (VALUES (11,'verify_funding','funding_liaison'),(11,'manage_task','funding_liaison'),
		             (12,'view_case','funding_liaison'),(12,'verify_funding','funding_liaison'),
		             (13,'view_case','clinician')) g(actor,capability,role);
	`)
	clerk := staffTestRequest(t, runtime, "clerk")
	path := "/sources/" + fundingTestID(22) + "/cases"
	observed := time.Now().UTC().Add(-time.Minute).Truncate(time.Second)
	intake := func(tag string, clinical, funding int) *httptest.ResponseRecorder {
		t.Helper()
		body := fmt.Sprintf(`{"epochId":%q,"patientIssuer":"H1","patientId":%q,"caseRef":%q,"practiceId":%q,
			"clinicalOwnerId":%q,"fundingLiaisonId":%q,"procedureCode":"CATARACT","side":"left","planRef":"A",
			"priority":"routine","waitingSince":%q,"waitingListRef":%q,"reference":"official-case/W1","observedAt":%q}`,
			fundingTestID(23), "P-"+tag, "C-"+tag, fundingTestID(21), fundingTestID(clinical), fundingTestID(funding),
			observed.Add(-7*24*time.Hour).Format(time.RFC3339), "W-"+tag, observed.Format(time.RFC3339))
		return clerk("POST", path, body, "", tag, "")
	}
	t.Run("clinical_owner_needs_verification_and_task_access", func(t *testing.T) {
		result := checkIntakeReply(t, intake("view-only", 13, 11), 422)
		if result["code"] != "intake_assignment_without_authority" {
			t.Fatalf("view-only clinician returned %v", result)
		}
	})
	fundingTestExec(t, admin, `
		INSERT INTO staff_grant (facility_id,staff_id,capability,role_code,scope_kind,practice_id,granted_by,valid_from)
		VALUES (id(1),id(13),'verify_clinical','clinician','practice',id(21),id(13),now());
	`)
	t.Run("clinical_verification_alone_cannot_open_assigned_work", func(t *testing.T) {
		checkIntakeReply(t, intake("clinical-no-tasks", 13, 11), 422)
	})
	fundingTestExec(t, admin, `
		INSERT INTO staff_grant (facility_id,staff_id,capability,role_code,scope_kind,practice_id,granted_by,valid_from)
		VALUES (id(1),id(13),'manage_task','clinician','practice',id(21),id(13),now());
	`)
	t.Run("funding_verification_alone_cannot_open_assigned_work", func(t *testing.T) {
		result := checkIntakeReply(t, intake("funding-no-tasks", 13, 12), 422)
		if result["code"] != "intake_assignment_without_authority" {
			t.Fatalf("funding liaison without assigned task access returned %v", result)
		}
	})
	fundingTestExec(t, admin, `
		INSERT INTO staff_grant (facility_id,staff_id,capability,role_code,scope_kind,practice_id,granted_by,valid_from)
		VALUES (id(1),id(13),'verify_funding','funding_liaison','practice',id(21),id(13),now()),
		       (id(1),id(12),'manage_task','funding_liaison','practice',id(21),id(13),now());
	`)
	t.Run("task_access_alone_cannot_confirm_clinical_work", func(t *testing.T) {
		checkIntakeReply(t, intake("no-clinical-verify", 12, 11), 422)
	})
	t.Run("cross_qualified_staff_can_own_both_tasks", func(t *testing.T) {
		result := checkIntakeReply(t, intake("cross-qualified", 13, 13), 201)
		var duties int
		err := admin.QueryRowContext(t.Context(), `
			SELECT count(*) FROM casebaton.case_assignment
			WHERE (facility_id,case_id,staff_id)=(fixture.id(1),$1,fixture.id(13))
			  AND duty IN ('clinical','funding')
		`, result["caseId"]).Scan(&duties)
		if err != nil || duties != 2 {
			t.Fatalf("cross-qualified owner did not receive both duties: %d, %v", duties, err)
		}
	})
	fundingTestExec(t, admin, `
		INSERT INTO staff_grant (facility_id,staff_id,capability,role_code,scope_kind,practice_id,granted_by,valid_from)
		VALUES (id(1),id(12),'verify_clinical','clinician','practice',id(21),id(13),now());
		UPDATE staff SET principal_kind='connector' WHERE (facility_id,staff.id)=(id(1),id(12));
	`)
	t.Run("connector_grants_do_not_make_a_staff_assignee", func(t *testing.T) {
		checkIntakeReply(t, intake("connector-clinical", 12, 11), 409)
		checkIntakeReply(t, intake("connector-funding", 13, 12), 409)
	})
	var intakeCases int
	err := admin.QueryRowContext(t.Context(), `
		SELECT count(*) FROM casebaton.operative_case
		WHERE facility_id=fixture.id(1) AND waiting_list_ref LIKE 'W-%'
	`).Scan(&intakeCases)
	if err != nil || intakeCases != 1 {
		t.Fatalf("expected one case from the qualified intake: %d, %v", intakeCases, err)
	}
}

package staff

import (
	"database/sql"
	"fmt"
	"testing"

	"github.com/nyashahama/casebaton/internal/staff/cases"
)

func seedClinicalListReview(t *testing.T, admin *sql.DB) {
	t.Helper()
	fundingTestExec(t, admin, `
		INSERT INTO staff_grant (facility_id,staff_id,capability,role_code,scope_kind,source_id,granted_by,valid_from)
		VALUES (id(1),id(12),'review_source_identity','source_reviewer','source',id(22),id(13),now()),
		       (id(1),id(12),'import_list','list_owner','source',id(22),id(13),now());
		INSERT INTO staff_grant (facility_id,staff_id,capability,role_code,scope_kind,granted_by,valid_from)
		SELECT id(1),id(actor),capability,role,'facility',id(13),now()
		FROM (VALUES (12,'booker'),(13,'clinician')) g(actor,role)
		CROSS JOIN unnest(ARRAY['view_case','manage_task']) capability;
		INSERT INTO staff_grant (facility_id,staff_id,capability,role_code,scope_kind,case_id,granted_by,valid_from)
		VALUES (id(1),id(13),'verify_clinical','clinician','case',id(40),id(13),now());
		INSERT INTO case_assignment (facility_id,case_id,staff_id,duty,assigned_by)
		VALUES (id(1),id(40),id(13),'clinical',id(13));
		INSERT INTO source_entity (facility_id,id,epoch_id,entity_kind,issuer,external_key)
		VALUES (id(1),id(851),id(23),'booking','theatre','booking'),
		       (id(1),id(853),id(23),'case','theatre','episode'),
		       (id(1),id(854),id(23),'patient','H1','person');
		INSERT INTO identity_link_revision
			(facility_id,entity_id,entity_kind,revision,state,booking_id,case_id,person_id,source_observation_id,verified_by)
		VALUES (id(1),id(851),'booking',1,'verified',id(60),NULL,NULL,id(80),id(12)),
		       (id(1),id(853),'case',1,'verified',NULL,id(40),NULL,id(80),id(12)),
		       (id(1),id(854),'patient',1,'verified',NULL,NULL,id(30),id(80),id(12));
	`)
}

func taskVersion(view map[string]any) string {
	return fmt.Sprintf(`"%.0f"`, view["version"])
}

func TestOpeningClinicalMismatchSourceReconciliation(t *testing.T) {
	admin, runtime := fundingTestDatabase(t)
	seedClinicalListReview(t, admin)
	booker := openingTestCall(t, runtime, "booker")
	issuesPath := "/sources/" + fundingTestID(22) + "/issues"
	sourceReviewImport(t, admin, runtime, 7, "booking", "right")
	issue := booker("GET", issuesPath, "", "", "", 200)["items"].([]any)[0].(map[string]any)
	actionPath := issuesPath + "/" + issue["issueId"].(string) + "/actions"
	body := `{"action":"reconcile","sourceRef":"checked-roster"}`
	sourceReviewImport(t, admin, runtime, 8, "booking", "right")
	booker("POST", actionPath, body, taskVersion(issue), "still-wrong", 422)
	sourceReviewImport(t, admin, runtime, 9, "booking")
	fundingTestExec(t, admin, `UPDATE source_system SET list_max_age=interval '1 microsecond' WHERE id=id(22)`)
	booker("POST", actionPath, body, taskVersion(issue), "stale-source", 422)
	fundingTestExec(t, admin, `UPDATE source_system SET list_max_age=interval '2 days' WHERE id=id(22)`)
	booker("POST", actionPath, body, taskVersion(issue), "matches", 200)
}

func TestOpeningClinicalListReviewConfirmation(t *testing.T) {
	admin, runtime := fundingTestDatabase(t)
	seedClinicalListReview(t, admin)
	booker := openingTestCall(t, runtime, "booker")
	clinician := openingTestCall(t, runtime, "supervisor")
	issuesPath := "/sources/" + fundingTestID(22) + "/issues"
	sourceReviewImport(t, admin, runtime, 7, "booking", "right")
	task := clinician("GET", "/tasks", "", "", "", 200)["items"].([]any)[0].(map[string]any)
	taskPath := "/tasks/" + task["taskId"].(string)
	actionPath := taskPath + "/actions"
	version := taskVersion(task)
	observation := func() string {
		t.Helper()
		var id string
		if err := admin.QueryRowContext(t.Context(), "SELECT current_observation_id FROM casebaton.booking WHERE (facility_id,id)=($1,$2)",
			fundingTestID(1), fundingTestID(60)).Scan(&id); err != nil {
			t.Fatal(err)
		}
		return id
	}
	resolve := func(id string) string {
		return fmt.Sprintf(`{"action":"resolve","reason":"confirmed procedure and side","bookingObservationId":%q}`, id)
	}
	sourceReviewImport(t, admin, runtime, 8, "booking")
	correction := observation()
	body := resolve(correction)
	issue := booker("GET", issuesPath, "", "", "", 200)["items"].([]any)[0].(map[string]any)
	if out := clinician("POST", actionPath, body, version, "before-source-review", 422); out["code"] != "verified_replacement_publication_required" {
		t.Fatalf("expected the unreconciled source hold: %v", out)
	}
	booker("POST", issuesPath+"/"+issue["issueId"].(string)+"/actions",
		`{"action":"reconcile","sourceRef":"corrected-roster"}`, taskVersion(issue), "reconcile", 200)
	task = clinician("GET", taskPath, "", "", "", 200)
	if review, ok := task["clinicalReview"].(map[string]any); !ok ||
		review["bookingObservationId"] != correction || review["canConfirm"] != true ||
		review["listedProcedure"] != "CATARACT" || review["listedSide"] != "left" || review["caseSide"] != "left" {
		t.Fatalf("task did not show the current correction: %v", task)
	}
	booker("POST", actionPath, body, version, "unassigned", 404)
	fundingTestExec(t, admin, `UPDATE case_assignment SET ended_at=now() WHERE (staff_id,case_id)=(id(13),id(40))`)
	clinician("POST", actionPath, body, version, "unassigned-case", 403)
	fundingTestExec(t, admin, `INSERT INTO case_assignment (facility_id,case_id,staff_id,duty,assigned_by)
		VALUES (id(1),id(40),id(13),'clinical',id(13))`)
	clinician("POST", actionPath, body, `"2"`, "old-task", 412)
	clinician("POST", actionPath, `{"action":"resolve","reason":"free text"}`, version, "missing-proof", 422)
	sourceReviewImport(t, admin, runtime, 9, "booking")
	clinician("POST", actionPath, body, version, "old-publication", 412)
	body = resolve(observation())
	fundingTestExec(t, admin, `UPDATE source_system SET list_max_age=interval '1 microsecond' WHERE id=id(22)`)
	clinician("POST", actionPath, body, version, "stale-publication", 422)
	fundingTestExec(t, admin, `UPDATE source_system SET list_max_age=interval '2 days' WHERE id=id(22)`)
	blocked, err := admin.BeginTx(t.Context(), nil)
	if err != nil {
		t.Fatal(err)
	}
	defer blocked.Rollback()
	if _, err := blocked.ExecContext(t.Context(), `
		SELECT id FROM casebaton.booking WHERE (facility_id,id)=($1,$2) FOR UPDATE
	`, fundingTestID(1), fundingTestID(60)); err != nil {
		t.Fatal(err)
	}
	if conflict := clinician("POST", actionPath, body, version, "confirmed", 409); conflict["code"] != "booking_update_in_progress" {
		t.Fatalf("expected the concurrent booking conflict: %v", conflict)
	}
	if err := blocked.Rollback(); err != nil {
		t.Fatal(err)
	}
	saved := clinician("POST", actionPath, body, version, "confirmed", 200)
	if saved["state"] != "resolved" || saved["evidenceId"] == nil || saved["bookingObservationId"] != observation() {
		t.Fatalf("clinical review did not record attributable evidence: %v", saved)
	}
	var verifiedBy, linkedObservation, commandActor string
	if err := admin.QueryRowContext(t.Context(), `
		SELECT e.verified_by,e.item_ref,a.principal_id
		FROM casebaton.readiness_evidence e
		JOIN casebaton.audit_event a ON (a.facility_id,a.object_ref,a.command_id)=(e.facility_id,$2,$3)
		WHERE (e.facility_id,e.id,e.case_id,e.kind)=($4,$1,$5,'clinical_list_review')
	`, saved["evidenceId"], task["taskId"], saved["commandId"], fundingTestID(1), fundingTestID(40)).
		Scan(&verifiedBy, &linkedObservation, &commandActor); err != nil || verifiedBy != fundingTestID(13) ||
		linkedObservation != observation() || commandActor != verifiedBy {
		t.Fatalf("missing attributed confirmation for observation %s by %s: %v", linkedObservation, verifiedBy, err)
	}
	if replay := clinician("POST", actionPath, body, version, "confirmed", 200); replay["commandId"] != saved["commandId"] {
		t.Fatalf("identical confirmation did not replay the original receipt: %v", replay)
	}
	clinicianReceipt := staffTestRequest(t, runtime, "supervisor")
	if receipt := clinicianReceipt("GET", "/command-receipt", "", "", "confirmed", cases.TaskOperation); receipt.Code != 200 {
		t.Fatalf("clinical confirmation receipt returned %d: %s", receipt.Code, receipt.Body)
	}
	clinician("POST", actionPath, resolve(correction), version, "confirmed", 409)
	fundingTestExec(t, admin, `UPDATE staff_grant SET revoked_at=now(),revoked_by=id(13) WHERE capability='verify_clinical'`)
	clinician("POST", actionPath, body, version, "confirmed", 403)
	if receipt := clinicianReceipt("GET", "/command-receipt", "", "", "confirmed", cases.TaskOperation); receipt.Code != 403 {
		t.Fatalf("revoked clinical grant retained receipt access: %d %s", receipt.Code, receipt.Body)
	}
	fundingTestExec(t, admin, `INSERT INTO staff_grant (facility_id,staff_id,capability,role_code,scope_kind,case_id,granted_by,valid_from)
		VALUES (id(1),id(13),'verify_clinical','clinician','case',id(40),id(13),now())`)

	fundingTestExec(t, admin, `UPDATE source_system SET list_max_age=interval '1 microsecond' WHERE id=id(22)`)
	if stale := clinician("GET", taskPath, "", "", "", 200); stale["state"] != "open" {
		t.Fatalf("stale confirmation still looks current: %v", stale)
	}
	fundingTestExec(t, admin, `UPDATE source_system SET list_max_age=interval '2 days' WHERE id=id(22)`)
	sourceReviewImport(t, admin, runtime, 10, "booking", "right")
	reopened := clinician("GET", taskPath, "", "", "", 200)
	if reopened["state"] != "open" || reopened["version"] != saved["version"].(float64)+1 {
		t.Fatalf("recurring mismatch was not recorded as new work on the same task: %v", reopened)
	}
	clinician("POST", actionPath, body, taskVersion(saved), "prior-confirmation", 412)
	if replay := clinician("POST", actionPath, body, version, "confirmed", 200); replay["commandId"] != saved["commandId"] {
		t.Fatalf("historical receipt changed after a new mismatch: %v", replay)
	}
	if after := clinician("GET", taskPath, "", "", "", 200); after["state"] != "open" || after["version"] != reopened["version"] {
		t.Fatalf("historical replay changed the current task: %v", after)
	}
	sourceReviewImport(t, admin, runtime, 11, "booking")
	issue = booker("GET", issuesPath, "", "", "", 200)["items"].([]any)[0].(map[string]any)
	booker("POST", issuesPath+"/"+issue["issueId"].(string)+"/actions",
		`{"action":"reconcile","sourceRef":"second-correction"}`, taskVersion(issue), "reconcile-again", 200)
	next := clinician("POST", actionPath, resolve(observation()), taskVersion(reopened), "reconfirmed", 200)
	if next["state"] != "resolved" || next["evidenceId"] == saved["evidenceId"] || next["taskId"] != saved["taskId"] {
		t.Fatalf("recurring mismatch did not record a new confirmation on the same work: %v", next)
	}
}

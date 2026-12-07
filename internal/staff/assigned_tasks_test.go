package staff

import (
	"fmt"
	"testing"
	"time"

	"github.com/nyashahama/casebaton/internal/staff/core"
)

func TestFundingAssignedTaskReopensWhenProofExpires(t *testing.T) {
	admin, runtime := fundingTestDatabase(t)
	fundingTestExec(t, admin, `
		INSERT INTO staff_grant (facility_id,staff_id,capability,role_code,scope_kind,case_id,granted_by,valid_from)
		VALUES (id(1),id(11),'manage_task','funding_liaison','case',id(40),id(13),now())
	`)
	liaison := openingTestCall(t, runtime, "liaison")
	casePath := "/cases/" + fundingTestID(40)
	current := liaison("GET", casePath, "", "", "", 200)
	proof := fundingTestProof(t, current["bookingDate"].(string), time.Now().UTC().Add(-time.Hour).Format(time.RFC3339), "cover-for-today")
	saved := liaison("POST", casePath+"/evidence", proof, fmt.Sprintf(`"%.0f"`, current["caseVersion"]), "cover", 200)
	liaison("POST", casePath+"/evidence", proof, fmt.Sprintf(`"%.0f"`, current["caseVersion"]), "cover", 200)
	checkAuditAccess(t, admin, 11, "read", "command_receipt", fmt.Sprintf("%x", core.Digest("cover")), "allowed")
	taskPath := "/tasks/" + saved["taskId"].(string)
	if task := liaison("GET", taskPath, "", "", "", 200); task["state"] != "resolved" {
		t.Fatalf("fresh funding did not resolve the task: %v", task)
	}
	// Shorten the approved source age. No worker runs between these requests.
	fundingTestExec(t, admin, `UPDATE source_system SET list_max_age=interval '5 minutes' WHERE id=id(22)`)
	current = liaison("GET", casePath, "", "", "", 200)
	if current["fundingStatus"] != "needs_verification" {
		t.Fatalf("expected stale funding on the case: %v", current)
	}
	items := liaison("GET", "/tasks", "", "", "", 200)["items"].([]any)
	if len(items) != 1 || items[0].(map[string]any)["taskId"] != saved["taskId"] || items[0].(map[string]any)["state"] != "open" {
		t.Fatalf("expired funding disappeared from the owner's queue: %v", items)
	}
	task := liaison("GET", taskPath, "", "", "", 200)
	if task["state"] != "open" {
		t.Fatalf("expired funding on task detail: %v", task)
	}
	ack := liaison("POST", taskPath+"/actions", `{"action":"acknowledge","reason":"request updated proof"}`,
		fmt.Sprintf(`"%.0f"`, task["version"]), "recheck", 200)
	if ack["state"] != "in_progress" || ack["evidenceId"] != saved["evidenceId"] {
		t.Fatalf("funding recheck lost its state or original evidence: %v", ack)
	}
}

func TestOpeningAssignedReadinessAfterSourceExpiry(t *testing.T) {
	admin, runtime := fundingTestDatabase(t)
	fundingTestExec(t, admin, `
		INSERT INTO staff_grant (facility_id,staff_id,capability,role_code,scope_kind,granted_by,valid_from)
		VALUES (id(1),id(10),'manage_task','coordinator','facility',id(13),now());
		INSERT INTO site_policy (facility_id,id,revision,effective_from,approved_by,rules)
		VALUES (id(1),id(820),2,now()-interval '1 week',id(13),
		    '{"candidateReview":{"requirements":[{"kind":"clinical","maxAgeHours":24}]}}');
		UPDATE site_control SET policy_id=id(820) WHERE facility_id=id(1);
		INSERT INTO source_observation (facility_id,id,epoch_id,observation_kind,source_locator,observed_at,observed_by)
		VALUES (id(1),id(821),id(23),'clinical','reviewed-on-Friday',now()-interval '25 hours',id(10));
		INSERT INTO readiness_evidence (facility_id,id,case_id,kind,booking_id,status,issuer,verified_by,
		    source_observation_id,policy_id,procedure_code,side,provider_id,valid_dates)
		VALUES (id(1),id(822),id(40),'clinical',id(60),'verified','theatre',id(10),id(821),id(820),'CATARACT','left',
		    id(112),daterange(slot_start(0)::date,slot_start(0)::date,'[]'));
		INSERT INTO work_task (facility_id,id,case_id,requirement_kind,context_kind,booking_id,owner_staff_id,due_at,state,evidence_id)
		VALUES (id(1),id(823),id(40),'clinical','booking',id(60),id(10),slot_start(0),'resolved',id(822))
	`)
	clerk := openingTestCall(t, runtime, "clerk")
	items := clerk("GET", "/tasks", "", "", "", 200)["items"].([]any)
	if len(items) != 1 || items[0].(map[string]any)["taskId"] != fundingTestID(823) || items[0].(map[string]any)["state"] != "open" {
		t.Fatalf("expired clinical check missing from assigned work: %v", items)
	}
}

package staff

import (
	"testing"
)

func TestOpeningRestrictedExportsExpireAndRecheckTheGrant(t *testing.T) {
	admin, runtime := fundingTestDatabase(t)
	fundingTestExec(t, admin, `
		INSERT INTO staff_grant (facility_id,staff_id,capability,role_code,scope_kind,granted_by,valid_from)
		VALUES (id(1),id(10),'export_case','information_officer','facility',id(13),now());
		INSERT INTO retention_rule (facility_id,policy_id,data_class,start_event,retain_for,disposal_method,accountable_staff_id)
		VALUES (id(1),id(20),'case_export','created','2 seconds','expire_access',id(13));
		UPDATE site_control SET export_enabled=true WHERE facility_id=id(1);
	`)
	create := "/cases/" + fundingTestID(41) + "/exports"
	body := `{"purpose":"case access request"}`
	clerk := openingTestCall(t, runtime, "clerk")
	liaison := openingTestCall(t, runtime, "liaison")
	liaison("POST", create, body, "", "no-export-grant", 403)
	saved := clerk("POST", create, body, "", "export-case", 201)
	path := "/exports/" + saved["exportId"].(string)
	result := clerk("GET", path, "", "", "", 200)
	if result["exportId"] != saved["exportId"] || result["caseId"] != fundingTestID(41) ||
		result["procedure"] != "CATARACT" || result["expiresAt"] == nil {
		t.Fatalf("scoped case export: %v", result)
	}
	fundingTestExec(t, admin, `
		SELECT pg_sleep(greatest(0, (SELECT extract(epoch FROM max(expires_at)-clock_timestamp()) FROM restricted_export)));
	`)
	clerk("GET", path, "", "", "", 410)

	fundingTestExec(t, admin, `
		UPDATE staff_grant SET revoked_at=clock_timestamp(),revoked_by=id(13)
		WHERE (facility_id,staff_id,capability)=(id(1),id(10),'export_case');
	`)
	clerk("GET", path, "", "", "", 403)
	replay := staffTestRequest(t, runtime, "clerk")("GET", "/command-receipt", "", "", "export-case", "export_case")
	if replay.Code != 403 {
		t.Fatalf("revoked export receipt returned %d: %s", replay.Code, replay.Body)
	}
}

func TestOpeningRestrictedExportCanBeRevoked(t *testing.T) {
	admin, runtime := fundingTestDatabase(t)
	fundingTestExec(t, admin, `
		INSERT INTO staff_grant (facility_id,staff_id,capability,role_code,scope_kind,granted_by,valid_from)
		VALUES (id(1),id(10),'export_case','information_officer','facility',id(13),now());
		INSERT INTO retention_rule (facility_id,policy_id,data_class,start_event,retain_for,disposal_method,accountable_staff_id)
		VALUES (id(1),id(20),'case_export','created','1 hour','expire_access',id(13));
		UPDATE site_control SET export_enabled=true WHERE facility_id=id(1);
	`)
	clerk := openingTestCall(t, runtime, "clerk")
	saved := clerk("POST", "/cases/"+fundingTestID(41)+"/exports", `{"purpose":"verified data access"}`, "", "prepare", 201)
	path := "/exports/" + saved["exportId"].(string)
	clerk("POST", path+"/revocations", `{"reason":"request withdrawn"}`, "\"1\"", "revoke", 201)
	clerk("GET", path, "", "", "", 410)
}

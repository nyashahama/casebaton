package staff

import "testing"

func TestOpeningSourceDirectoryProvidesScopedIntegrationIDs(t *testing.T) {
	admin, runtime := fundingTestDatabase(t)
	fundingTestExec(t, admin, `
		INSERT INTO staff_grant (facility_id,staff_id,capability,role_code,scope_kind,source_id,granted_by,valid_from)
		VALUES (id(1),id(10),'import_list','theatre_clerk','source',id(22),id(13),now());
	`)
	clerk := openingTestCall(t, runtime, "clerk")
	result := clerk("GET", "/sources", "", "", "", 200)
	sources := result["items"].([]any)
	if len(sources) != 1 {
		t.Fatalf("source scope: %v", result)
	}
	source := sources[0].(map[string]any)
	if source["sourceId"] != fundingTestID(22) || source["activeEpochId"] != fundingTestID(23) ||
		len(source["sessions"].([]any)) == 0 || source["sessions"].([]any)[0].(map[string]any)["sessionId"] != fundingTestID(50) {
		t.Fatalf("expected source, epoch and session IDs: %v", result)
	}
	liaison := openingTestCall(t, runtime, "liaison")("GET", "/sources", "", "", "", 200)
	if len(liaison["items"].([]any)) != 0 {
		t.Fatalf("source directory leaked a source grant: %v", liaison)
	}
	clerk("GET", "/sources?from=2027-01-01", "", "", "", 400)
}

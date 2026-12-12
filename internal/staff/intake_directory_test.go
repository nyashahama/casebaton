package staff

import (
	"fmt"
	"net/url"
	"strings"
	"testing"
	"time"
)

func TestOpeningIntakeOptionsRespectSourceAndAssignmentScope(t *testing.T) {
	admin, runtime := fundingTestDatabase(t)
	fundingTestExec(t, admin, `
		INSERT INTO source_system (facility_id,id,namespace,owner_id,deputy_id,list_max_age)
		VALUES (id(1),id(24),'other-source',id(12),id(13),interval '1 day');
		INSERT INTO source_epoch (facility_id,id,source_id,epoch_key,active,approved_by)
		VALUES (id(1),id(25),id(24),'other-epoch',true,id(13));
		INSERT INTO practice (facility_id,id,reference)
		VALUES (id(1),id(26),'NO-FUNDING-GRANT'),(id(2),id(27),'OTHER-FACILITY');
		INSERT INTO staff (facility_id,id,issuer,subject,principal_kind,inactive_at)
		VALUES (id(1),id(14),'urn:test','inactive-clinical','staff',now()),
		       (id(1),id(15),'urn:test','service-principal','service',NULL),
		       (id(1),id(16),'urn:test','view-only','staff',NULL);
		INSERT INTO staff_grant (facility_id,staff_id,capability,role_code,scope_kind,source_id,granted_by,valid_from)
		SELECT id(1),id(x.subject),x.cap,'intake-test','source',id(22),id(13),now()
		FROM (VALUES (10,'register_intake_session'),(10,'register_intake_case'),
		             (12,'register_intake_session'),(11,'register_intake_case')) x(subject,cap);
		INSERT INTO staff_grant (facility_id,staff_id,capability,role_code,scope_kind,practice_id,granted_by,valid_from)
		SELECT id(1),id(x.subject),x.cap,'intake-test','practice',id(x.practice),id(13),now()
		FROM (VALUES (13,'view_case',21),(13,'manage_task',21),(13,'verify_clinical',21),
		             (13,'view_case',26),(13,'manage_task',26),(13,'verify_clinical',26),
		             (11,'verify_funding',21),(11,'manage_task',21),
		             (14,'view_case',21),(14,'manage_task',21),(14,'verify_clinical',21),
		             (15,'view_case',21),(15,'manage_task',21),(15,'verify_clinical',21),
		             (16,'view_case',21),(16,'verify_clinical',21)) x(subject,cap,practice);
		INSERT INTO staff_grant (facility_id,staff_id,capability,role_code,scope_kind,granted_by,valid_from)
		SELECT id(1),id(10),cap,'intake-test','facility',id(13),now()
		FROM unnest(ARRAY['manage_task','verify_clinical','verify_funding']) cap;
		INSERT INTO facility_resource (facility_id,id,resource_kind,source_ref)
		VALUES (id(2),id(114),'room','OTHER-ROOM'),(id(1),id(115),'equipment','OTHER-EQUIPMENT');
	`)
	clerk := openingTestCall(t, runtime, "clerk")
	booker := openingTestCall(t, runtime, "booker")
	liaison := openingTestCall(t, runtime, "liaison")
	path := "/sources/" + fundingTestID(22) + "/intake-options"
	bookerSources := booker("GET", "/sources", "", "", "", 200)
	sources := bookerSources["items"].([]any)
	if len(sources) != 1 {
		t.Fatalf("intake-only actor needs their source: %v", bookerSources)
	}
	source := sources[0].(map[string]any)
	if source["sourceId"] != fundingTestID(22) || source["activeEpochId"] != fundingTestID(23) ||
		len(source["sessions"].([]any)) != 0 {
		t.Fatalf("intake-only actor has source setup, without broader session visibility: %v", source)
	}

	var start time.Time
	if err := admin.QueryRowContext(t.Context(), "SELECT fixture.slot_start(0)").Scan(&start); err != nil {
		t.Fatal(err)
	}
	end := start.Add(time.Hour)
	window := url.Values{"startsAt": {start.Format(time.RFC3339)}, "endsAt": {end.Format(time.RFC3339)}}
	options := clerk("GET", path+"?"+window.Encode(), "", "", "", 200)
	if options["sourceId"] != fundingTestID(22) || options["activeEpochId"] != fundingTestID(23) ||
		options["canRegisterSession"] != true || options["canRegisterCase"] != true ||
		fmt.Sprint(options["roomRefs"]) != "[R2]" || fmt.Sprint(options["surgeonRefs"]) != "[DR5]" {
		t.Fatalf("only compatible resources may be selected: %v", options)
	}
	practices := options["practices"].([]any)
	if len(practices) != 1 {
		t.Fatalf("only practices with eligible staff for both duties may be selected: %v", practices)
	}
	practice := practices[0].(map[string]any)
	assertStaff := func(key string, expected map[string]string) {
		t.Helper()
		staff := practice[key].([]any)
		if len(staff) != len(expected) {
			t.Fatalf("%s eligible staff: %v", key, staff)
		}
		for _, option := range staff {
			item := option.(map[string]any)
			if len(item) != 2 || item["subject"] != expected[fmt.Sprint(item["staffId"])] {
				t.Fatalf("wrong or overbroad staff fields: %v", item)
			}
		}
	}
	if practice["practiceId"] != fundingTestID(21) || practice["practiceRef"] != "PRACTICE" {
		t.Fatalf("practice reference unavailable: %v", practice)
	}
	assertStaff("clinicalOwners", map[string]string{fundingTestID(13): "supervisor"})
	assertStaff("fundingLiaisons", map[string]string{fundingTestID(11): "liaison"})

	sessionOnly := booker("GET", path, "", "", "", 200)
	if sessionOnly["canRegisterCase"] != false || len(sessionOnly["practices"].([]any)) != 0 ||
		fmt.Sprint(sessionOnly["roomRefs"]) != "[R1 R2]" {
		t.Fatalf("session-only actor got case options or lost configured resources: %v", sessionOnly)
	}
	liaison("GET", path, "", "", "", 403)
	clerk("GET", strings.Replace(path, fundingTestID(22), fundingTestID(24), 1), "", "", "", 403)
	clerk("GET", path+"?startsAt="+url.QueryEscape(start.Format(time.RFC3339)), "", "", "", 400)
	fundingTestExec(t, admin, `
		UPDATE staff_grant SET revoked_at=clock_timestamp(),revoked_by=id(13)
		WHERE staff_id=id(10) AND capability='register_intake_session';
	`)
	caseOnly := clerk("GET", path, "", "", "", 200)
	if caseOnly["canRegisterSession"] != false || len(caseOnly["roomRefs"].([]any)) != 0 ||
		len(caseOnly["surgeonRefs"].([]any)) != 0 || len(caseOnly["practices"].([]any)) != 1 {
		t.Fatalf("case-only actor got session options or lost practice options: %v", caseOnly)
	}
	clerk("GET", path+"?"+window.Encode(), "", "", "", 403)
	checkAuditAccess(t, admin, 10, "read", "intake_options", fundingTestID(22), "allowed")
	fundingTestExec(t, admin, `
		UPDATE staff_grant SET revoked_at=clock_timestamp(),revoked_by=id(13)
		WHERE staff_id=id(13) AND capability='verify_clinical';
	`)
	if current := clerk("GET", path, "", "", "", 200); len(current["practices"].([]any)) != 0 {
		t.Fatalf("revoked assignee remains visible: %v", current)
	}
	fundingTestExec(t, admin, `
		UPDATE staff_grant SET revoked_at=clock_timestamp(),revoked_by=id(13)
		WHERE staff_id=id(10) AND capability='register_intake_case';
		INSERT INTO staff_grant (facility_id,staff_id,capability,role_code,scope_kind,source_id,granted_by,valid_from)
		VALUES (id(1),id(10),'record_waiting_observation','intake-test','source',id(22),id(13),now()),
		       (id(1),id(10),'register_booking_identity','intake-test','source',id(24),id(13),now());
	`)
	waiting := clerk("GET", path, "", "", "", 200)
	if waiting["canRecordWaiting"] != true || waiting["canRegisterBooking"] != false ||
		len(waiting["roomRefs"].([]any))+len(waiting["practices"].([]any))+len(waiting["surgeonRefs"].([]any)) != 0 {
		t.Fatalf("waiting-only staff received unrelated intake options: %v", waiting)
	}
	booking := clerk("GET", strings.Replace(path, fundingTestID(22), fundingTestID(24), 1), "", "", "", 200)
	if booking["canRegisterBooking"] != true || booking["canRecordWaiting"] != false {
		t.Fatalf("booking-only source is not scoped to its own grant: %v", booking)
	}
	fundingTestExec(t, admin, `UPDATE site_control SET imports_enabled=false WHERE facility_id=id(1)`)
	clerk("GET", path, "", "", "", 409)
}

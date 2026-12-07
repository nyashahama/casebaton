package staff

import (
	"encoding/json"
	"net/http/httptest"
	"testing"
	"testing/fstest"

	"github.com/nyashahama/casebaton/internal/staff/cases"
	"github.com/nyashahama/casebaton/internal/staff/core"
)

func TestFundingWorklistDefault(t *testing.T) {
	admin, runtime := fundingTestDatabase(t)
	fundingTestExec(t, admin, `
		INSERT INTO source_system (facility_id,id,namespace,owner_id,deputy_id,list_max_age)
		VALUES (id(1),id(24),'additional',id(12),id(13),interval '2 days'),
		       (id(1),id(25),'archive',id(12),id(13),interval '2 days');
		INSERT INTO theatre_session (facility_id,id,source_id,session_ref,room_id,surgeon_id,slot)
		SELECT id(1),id(session),id(source),ref,id(111),id(surgeon),tstzrange(now()+starts,now()+ends,'[)')
		FROM (VALUES
			(500,24,'CURRENT',113,interval '-1 hour',interval '1 hour'),
			(501,24,'S11',113,interval '2 hours',interval '3 hours'),
			(502,24,'LATER',113,interval '4 hours',interval '5 hours'),
			(503,25,'OLD',113,interval '-5 days',interval '-4 days'),
			(504,25,'RECENT',113,interval '-1 day',interval '-23 hours'),
			(505,25,'UNSTAFFED',NULL,interval '1 hour',interval '2 hours')
		) v(session,source,ref,surgeon,starts,ends);
		INSERT INTO staff_grant (facility_id,staff_id,capability,role_code,scope_kind,case_id,granted_by,valid_from)
		VALUES (id(1),id(13),'view_worklist','clinician','case',id(41),id(13),now());
		INSERT INTO case_assignment (facility_id,case_id,staff_id,duty,assigned_by)
		VALUES (id(1),id(41),id(13),'clinical',id(13));
	`)
	clerk := openingTestCall(t, runtime, "clerk")
	liaison := openingTestCall(t, runtime, "liaison")
	supervisor := openingTestCall(t, runtime, "supervisor")
	booker := openingTestCall(t, runtime, "booker")

	assertSession := func(response map[string]any, ref string, id int) {
		t.Helper()
		if response["sessionId"] != ref || response["sessionUuid"] != fundingTestID(id) {
			t.Fatalf("wanted visible session %s/%s, got %v", ref, fundingTestID(id), response)
		}
	}
	assertSession(clerk("GET", "/worklist", "", "", "", 200), "CURRENT", 500)
	assertSession(clerk("GET", "/worklist?sessionId=&source=archive", "", "", "", 200), "RECENT", 504)
	assertSession(liaison("GET", "/worklist", "", "", "", 200), "S11", 50)
	assertSession(supervisor("GET", "/worklist", "", "", "", 200), "S13", 51)
	empty := liaison("GET", "/worklist?source=additional", "", "", "", 200)
	if empty["sessionId"] != "" || empty["sessionUuid"] != "" || empty["sourceStatus"] != "no_session" ||
		len(empty["items"].([]any)) != 0 || empty["publishedRevision"] != nil || empty["nextCursor"] != nil {
		t.Fatalf("scoped empty worklist exposed a session: %v", empty)
	}
	booker("GET", "/worklist", "", "", "", 403)

	if response := clerk("GET", "/worklist?sessionId=S11", "", "", "", 409); response["code"] != "session_ambiguous" {
		t.Fatalf("ordinary reference no longer detects ambiguity: %v", response)
	}
	assertSession(liaison("GET", "/worklist?sessionId=S11", "", "", "", 200), "S11", 50)
	assertSession(clerk("GET", "/worklist?sessionId=S11&source=additional", "", "", "", 200), "S11", 501)
	assertSession(clerk("GET", "/worklist?sessionId=S11&sessionUuid="+fundingTestID(501), "", "", "", 200), "S11", 501)
	assertSession(clerk("GET", "/worklist?sessionId="+fundingTestID(501), "", "", "", 200), "S11", 501)
	assertSession(clerk("GET", "/worklist?sessionUuid="+fundingTestID(501), "", "", "", 200), "S11", 501)
	liaison("GET", "/worklist?sessionUuid="+fundingTestID(501), "", "", "", 404)
	clerk("GET", "/worklist?sessionId=OTHER&sessionUuid="+fundingTestID(501), "", "", "", 404)
	clerk("GET", "/worklist?sessionUuid=nope", "", "", "", 400)

	fundingTestExec(t, admin, `
		UPDATE theatre_session SET slot=tstzrange(now()-interval '2 hours',now()-interval '1 hour','[)')
		WHERE (facility_id,theatre_session.id)=(id(1),id(500));
	`)
	assertSession(clerk("GET", "/worklist?source=additional", "", "", "", 200), "S11", 501)
	for _, test := range []struct {
		staff int
		want  cases.WorklistSessionDefault
	}{
		{10, cases.WorklistSessionDefault{Ref: "S11", ID: fundingTestID(501), Ambiguous: true}},
		{11, cases.WorklistSessionDefault{Ref: "S11", ID: fundingTestID(50)}},
		{12, cases.WorklistSessionDefault{}},
	} {
		ctx := t.Context()
		a := core.Actor{FacilityID: fundingTestID(1), StaffID: fundingTestID(test.staff)}
		tx, err := core.BeginFacility(ctx, runtime, a.FacilityID)
		if err != nil {
			t.Fatal(err)
		}
		got, err := cases.DefaultWorklistSession(ctx, tx, a, "")
		_ = tx.Rollback()
		if err != nil || got != test.want {
			t.Fatalf("session bootstrap for staff %d: got %+v, %v, want %+v", test.staff, got, err, test.want)
		}
	}
}

func TestFundingWorklistEmptyFacility(t *testing.T) {
	admin, runtime := fundingTestDatabase(t)
	fundingTestExec(t, admin, `
		INSERT INTO staff_grant (facility_id,staff_id,capability,role_code,scope_kind,granted_by,valid_from)
		VALUES (id(2),id(10),'view_worklist','clerk','facility',id(10),now());
	`)
	site := Site{FacilityID: fundingTestID(2), FacilityCode: "F2", Accounts: testStaffAccounts("clerk")}
	send := staffHTTPTestClient(t, Handler(runtime, site, fstest.MapFS{}))
	cookie := signInTestStaff(t, send, "clerk", site.Accounts["clerk"])
	request := httptest.NewRequest("GET", "http://localhost/v1/facilities/F2/worklist", nil)
	request.AddCookie(cookie)
	response := send(request)
	var list cases.FundingWorklist
	if response.Code != 200 || json.Unmarshal(response.Body.Bytes(), &list) != nil || list.SessionID != "" ||
		list.SessionUUID != "" || list.SourceStatus != "no_session" || list.Items == nil || len(list.Items) != 0 {
		t.Fatalf("empty facility worklist: %d %s", response.Code, response.Body)
	}
}

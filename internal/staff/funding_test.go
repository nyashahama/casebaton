package staff

import (
	"database/sql"
	"encoding/json"
	"fmt"
	"net/http/httptest"
	"os"
	"testing"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/stdlib"
)

func fundingTestID(n int) string {
	return fmt.Sprintf("00000000-0000-4000-8000-%012d", n)
}

func testWorklist(t *testing.T, db *sql.DB, actor Actor, query string) map[string]any {
	t.Helper()
	req := httptest.NewRequest("GET", "/worklist?"+query, nil)
	tx, err := beginFacility(t.Context(), db, actor.FacilityID)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback()
	reply, err := worklist(req, tx, actor)
	if err != nil || reply.Status != 200 {
		t.Fatalf("worklist: %v %v", reply, err)
	}
	data, err := json.Marshal(reply.Body)
	if err != nil {
		t.Fatal(err)
	}
	var decoded map[string]any
	if err := json.Unmarshal(data, &decoded); err != nil {
		t.Fatal(err)
	}
	return decoded
}

func TestFundingWorklist(t *testing.T) {
	admin, runtime := fundingTestDatabase(t)
	clerk := Actor{FacilityID: fundingTestID(1), FacilityCode: "F1", StaffID: fundingTestID(10)}
	liaison := Actor{FacilityID: fundingTestID(1), FacilityCode: "F1", StaffID: fundingTestID(11)}
	args := "sessionId=S11&taskState=unresolved&limit=1"

	before := testWorklist(t, runtime, clerk, args)
	if before["publishedRevision"] != nil || before["publishedRowCount"] != nil || before["sourceObservedAt"] != nil {
		t.Fatalf("unpublished list: %v", before)
	}
	fundingTestExec(t, admin, `
		INSERT INTO roster_import
			(facility_id,id,source_id,epoch_id,session_id,file_key,revision,schema_version,kind,coverage,
			 extracted_at,submitted_by,expected_rows,declared_file_sha256,file_sha256,object_ref)
		SELECT id(1),id(200),id(22),id(23),id(50),'test-list',7,1,'full',slot,
		       now(),id(10),0,decode(repeat('ab',32),'hex'),decode(repeat('ab',32),'hex'),'fixture:list'
		FROM theatre_session WHERE (facility_id,theatre_session.id)=(id(1),id(50));
		UPDATE roster_import SET state='published' WHERE (facility_id,id)=(id(1),id(200));
		-- Put a second booking in the session. The liaison is assigned to case 40 only.
		INSERT INTO booking_observation
			(facility_id,id,booking_id,case_id,session_id,source_observation_id,room_id,surgeon_id,slot,
			 listed_procedure,listed_side,disposition)
		SELECT id(1),id(201),id(61),id(41),id(50),id(81),id(110),id(112),
		       tstzrange(slot_start(0),slot_start(0)+interval '40 minutes','[)'),'CATARACT','left','booked';
		UPDATE booking SET current_observation_id=id(201) WHERE (facility_id,id)=(id(1),id(61));
	`)
	all := testWorklist(t, runtime, clerk, args)
	if all["publishedRevision"] != float64(7) || all["publishedRowCount"] != float64(0) || all["nextCursor"] == nil {
		t.Fatalf("whole-session worklist: %v", all)
	}
	second := testWorklist(t, runtime, clerk, args+"&cursor="+all["nextCursor"].(string))
	if len(second["items"].([]any)) != 1 || second["nextCursor"] != nil {
		t.Fatalf("second worklist page: %v", second)
	}
	some := testWorklist(t, runtime, liaison, args)
	if some["publishedRowCount"] != nil || some["publishedRevision"] != float64(7) || some["nextCursor"] != nil {
		t.Fatalf("restricted worklist leaked scope: %v", some)
	}
	items := some["items"].([]any)
	if len(items) == 1 && items[0].(map[string]any)["caseLabel"] != "W1" {
		t.Fatal("the assigned worklist must show the hospital waiting-list reference")
	}
	if len(items) != 1 || items[0].(map[string]any)["caseId"] != fundingTestID(40) {
		t.Fatalf("restricted worklist returned the wrong cases: %v", items)
	}
}

func fundingTestExec(t *testing.T, admin *sql.DB, body string) {
	t.Helper()
	if _, err := admin.ExecContext(t.Context(), "SET search_path=casebaton,fixture,public; SET app.facility='"+fundingTestID(1)+"';"+body); err != nil {
		t.Fatal(err)
	}
}

func fundingTestDatabase(t *testing.T) (*sql.DB, *sql.DB) {
	t.Helper()
	if os.Getenv("CASEBATON_FUNDING_TEST") != "1" {
		t.Skip("run with CASEBATON_FUNDING_TEST=1 and a disposable migrated fixture database")
	}
	config, err := pgx.ParseConfig("")
	if err != nil {
		t.Fatal(err)
	}
	admin := stdlib.OpenDB(*config)
	config.User = "casebaton_test_runtime"
	runtime := stdlib.OpenDB(*config)
	t.Cleanup(func() { runtime.Close(); admin.Close() })
	fundingTestExec(t, admin, `
		INSERT INTO staff_grant
			(facility_id,staff_id,capability,role_code,scope_kind,practice_id,granted_by,valid_from)
		SELECT id(1),id(10),cap,'clerk','facility',NULL::uuid,id(13),now()-interval '1 day'
		FROM unnest(ARRAY['view_worklist','view_case']) AS cap
		UNION ALL
		SELECT id(1),id(11),cap,'funding_liaison','practice',id(21),id(13),now()-interval '1 day'
		FROM unnest(ARRAY['view_worklist','view_case']) AS cap;
		INSERT INTO case_assignment (facility_id,case_id,staff_id,duty,assigned_by)
		VALUES (id(1),id(40),id(11),'funding',id(13));
	`)
	return admin, runtime
}

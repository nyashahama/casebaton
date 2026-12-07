package staff

import (
	"bytes"
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/json"
	"fmt"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"testing/fstest"
	"time"

	_ "github.com/jackc/pgx/v5/stdlib"

	"github.com/nyashahama/casebaton/internal/staff/core"
	"github.com/nyashahama/casebaton/internal/staff/sources"
)

// Run against a fresh runtime-role database with the staff import fixture loaded.
func TestImportWorkflow(t *testing.T) {
	dsn := os.Getenv("CASEBATON_IMPORT_TEST_DSN")
	if dsn == "" {
		t.Skip("set CASEBATON_IMPORT_TEST_DSN for the disposable PostgreSQL fixture")
	}
	db, err := sql.Open("pgx", dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()

	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	a := core.Actor{FacilityID: "00000000-0000-4000-8000-000000000001", FacilityCode: "F1",
		StaffID: "00000000-0000-4000-8000-000000000010"}
	initial, err := core.BeginFacility(ctx, db, a.FacilityID)
	if err != nil {
		t.Fatal(err)
	}
	var start, end time.Time
	err = initial.QueryRowContext(ctx, "SELECT lower(slot),upper(slot) FROM theatre_session WHERE session_ref='S11'").Scan(&start, &end)
	initial.Rollback()
	if err != nil {
		t.Fatal(err)
	}

	site := Site{FacilityID: a.FacilityID, FacilityCode: a.FacilityCode, SessionRef: "S11",
		Accounts: map[string]string{"clerk": "import-test"}}
	send := staffHTTPTestClient(t, Handler(db, site, fstest.MapFS{}))
	login := httptest.NewRequest("POST", "http://localhost/v1/login",
		strings.NewReader(`{"username":"clerk","password":"import-test"}`))
	login.Header.Set("Content-Type", "application/json")
	signed := send(login)
	if signed.Code != 200 || len(signed.Result().Cookies()) != 1 {
		t.Fatalf("import clerk sign-in returned %d: %s", signed.Code, signed.Body)
	}
	cookie := signed.Result().Cookies()[0]
	call := func(r *http.Request) *httptest.ResponseRecorder {
		r.Host = "localhost"
		r.AddCookie(cookie)
		r.Header.Set("X-CSRF-Token", csrfToken(cookie.Value))
		return send(r)
	}
	session := call(httptest.NewRequest("GET", "/v1/session", nil))
	var sessionFacts struct {
		CSRFToken string `json:"csrfToken"`
		CanImport bool   `json:"canImport"`
	}
	if err := json.Unmarshal(session.Body.Bytes(), &sessionFacts); err != nil ||
		session.Code != 200 || !sessionFacts.CanImport || sessionFacts.CSRFToken != csrfToken(cookie.Value) {
		t.Fatalf("import clerk session returned %d: %v", session.Code, err)
	}
	checkStatus := func(id, state, problem string, publication int64) {
		t.Helper()
		r := httptest.NewRequest("GET", "/v1/facilities/F1/imports/"+id, nil)
		reply := call(r)
		var got sources.ImportBatch
		if err := json.Unmarshal(reply.Body.Bytes(), &got); err != nil || reply.Code != 200 {
			t.Fatalf("read import returned %d: %v", reply.Code, err)
		}
		if got.State != state || (publication != 0 && (got.PublishedRevision == nil || *got.PublishedRevision != publication)) ||
			(problem == "" && got.Problem != nil) || (problem != "" && (got.Problem == nil || got.Problem.Code != problem)) {
			t.Fatalf("status %+v, problem %+v", got, got.Problem)
		}
		if problem == "invalid_interval" && (got.Problem.Record != 2 || got.Problem.Field != "endsAt") {
			t.Fatalf("expected a safe error at record 2, endsAt: %+v", got.Problem)
		}
	}
	extract := time.Now().UTC().Add(-time.Hour).Truncate(time.Second)
	makeRequest := func(rev int, surgeon, key string, invalidInterval bool, dispositions ...string) *http.Request {
		disposition := "booked"
		if len(dispositions) != 0 {
			disposition = dispositions[0]
		}
		rowEnd := start.Add(40 * time.Minute)
		if invalidInterval {
			rowEnd = start
		}
		roster := strings.Join(sources.ImportCSVHeader, ",") + "\n" + fmt.Sprintf(
			"B440,C731,H1,P4,R1,%s,%s,%s,CATARACT,left,%s\n", surgeon,
			start.Format(time.RFC3339), rowEnd.Format(time.RFC3339), disposition)
		manifest := fmt.Sprintf(`{"schemaVersion":1,"kind":"full","facilityId":"F1","source":"theatre","epoch":"E1","sessionId":"S11",
			"fileId":"S11-%d","revision":%d,"windowStart":%q,"windowEnd":%q,"extractedAt":%q,"rowCount":1,"sha256":"%x"}`,
			rev, rev, start.Format(time.RFC3339), end.Format(time.RFC3339), extract.Format(time.RFC3339), sha256.Sum256([]byte(roster)))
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
		r := httptest.NewRequest("POST", "/v1/facilities/F1/imports", &body)
		r.Header.Set("Content-Type", writer.FormDataContentType())
		r.Header.Set("Idempotency-Key", key)
		return r
	}
	submit := func(rev int, surgeon, key string, invalidInterval bool, dispositions ...string) sources.ImportReply {
		t.Helper()
		reply := call(makeRequest(rev, surgeon, key, invalidInterval, dispositions...))
		var result sources.ImportReply
		if err := json.Unmarshal(reply.Body.Bytes(), &result); err != nil || reply.Code != http.StatusAccepted {
			t.Fatalf("upload returned %d: %s", reply.Code, reply.Body)
		}
		return result
	}
	runWorker := func() {
		t.Helper()
		if worked, err := sources.ProcessNextImport(ctx, db, a.FacilityID); !worked || err != nil {
			t.Fatalf("worker: %t %v", worked, err)
		}
	}

	first := submit(7, "DR4", "test-import-7", false)
	checkStatus(first.ImportID, "received", "", 0)
	if replay := submit(7, "DR4", "test-import-7", false); replay != first {
		t.Fatalf("same key changed the receipt: %+v", replay)
	}
	if replay := submit(7, "DR4", "test-import-7-replay", false); replay.ImportID != first.ImportID || replay.CommandID == first.CommandID {
		t.Fatalf("new key for same file did not get its own command: %+v", replay)
	}
	r := httptest.NewRequest("GET", "/v1/facilities/F1/command-receipt", nil)
	r.Header.Set("Command-Operation", "import_list")
	r.Header.Set("Idempotency-Key", "test-import-7")
	receipt := call(r)
	var receiptBody sources.ImportReply
	if err := json.Unmarshal(receipt.Body.Bytes(), &receiptBody); err != nil || receipt.Code != 200 || receiptBody != first {
		t.Fatalf("import receipt returned %d: %s", receipt.Code, receipt.Body)
	}
	// Interrupt a worker waiting for the session lock. The saved file must still be ready.
	blocker, err := core.BeginFacility(ctx, db, a.FacilityID)
	if err != nil {
		t.Fatal(err)
	}
	defer blocker.Rollback()
	if _, err := blocker.ExecContext(ctx, `
		SELECT lock_import_session($1, '00000000-0000-4000-8000-000000000050')
	`, a.FacilityID); err != nil {
		t.Fatal(err)
	}
	workerCtx, stop := context.WithTimeout(ctx, 150*time.Millisecond)
	worked, workerErr := sources.ProcessNextImport(workerCtx, db, a.FacilityID)
	stop()
	if worked || workerErr == nil {
		t.Fatalf("interrupted worker: %t %v", worked, workerErr)
	}
	if err := blocker.Rollback(); err != nil {
		t.Fatal(err)
	}
	checkStatus(first.ImportID, "received", "", 0)
	// The canceled worker can still hold the file lock after the client times out.
	// Wait for PostgreSQL to release it before the next worker tries to claim the file.
	wait, err := core.BeginFacility(ctx, db, a.FacilityID)
	if err != nil {
		t.Fatal(err)
	}
	defer wait.Rollback()
	if _, err := wait.ExecContext(ctx, "SELECT id FROM roster_import WHERE (facility_id,id)=($1,$2) FOR UPDATE", a.FacilityID, first.ImportID); err != nil {
		t.Fatal(err)
	}
	if err := wait.Commit(); err != nil {
		t.Fatal(err)
	}
	runWorker()
	checkStatus(first.ImportID, "published", "", 7)

	invalid := submit(8, "DR4", "test-import-8", true)
	runWorker()
	checkStatus(invalid.ImportID, "rejected", "invalid_interval", 7)
	verify, err := core.BeginFacility(ctx, db, a.FacilityID)
	if err != nil {
		t.Fatal(err)
	}
	var scopedHold bool
	err = verify.QueryRowContext(ctx, `
		SELECT EXISTS (SELECT FROM source_issue WHERE import_id = $1 AND resolved_at IS NULL
		 AND booking_id = '00000000-0000-4000-8000-000000000060')
	`, invalid.ImportID).Scan(&scopedHold)
	verify.Rollback()
	if err != nil || !scopedHold {
		t.Fatalf("bad booking needs a scoped hold: %t %v", scopedHold, err)
	}
	fixed := submit(9, "DR5", "test-import-9", false)
	runWorker()
	checkStatus(invalid.ImportID, "rejected", "invalid_interval", 9)
	checkStatus(fixed.ImportID, "published", "", 9)

	older := submit(6, "DR4", "test-import-6", false)
	runWorker()
	checkStatus(older.ImportID, "rejected", "older_revision", 9)
	conflict := submit(9, "DR4", "test-import-conflict", false)
	checkStatus(conflict.ImportID, "rejected", "source_conflict", 9)
	if reply := call(makeRequest(9, "DR4", "test-import-9", false)); reply.Code != 409 || !strings.Contains(reply.Body.String(), "key_reused") {
		t.Fatalf("changed payload under same key returned %d: %s", reply.Code, reply.Body)
	}

	tx, err := core.BeginFacility(ctx, db, a.FacilityID)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback()
	var count int
	if err := tx.QueryRowContext(ctx, `
		SELECT count(*) FROM work_task WHERE booking_id = '00000000-0000-4000-8000-000000000060'
		 AND requirement_kind = 'funding'
	`).Scan(&count); err != nil || count != 1 {
		t.Fatalf("expected one funding task, got %d: %v", count, err)
	}
	if err := tx.Rollback(); err != nil {
		t.Fatal(err)
	}

	// Publish the cancellation through the real worker, then confirm the same release as the booker.
	cancelled := submit(10, "DR5", "cancel-booking", false, "cancelled")
	runWorker()
	checkStatus(cancelled.ImportID, "published", "", 10)
	booker := openingTestCall(t, db, "booker")
	releasePath := "/bookings/" + fundingTestID(60) + "/release-follow-up"
	confirmRelease := func(key string) (map[string]any, map[string]any) {
		t.Helper()
		view := booker("GET", releasePath, "", "", "", 200)
		body := fmt.Sprintf(`{"bookingObservationId":%q}`, view["bookingObservationId"])
		reply := booker("POST", releasePath, body, "", key, 201)
		return view, reply
	}
	view, confirmed := confirmRelease("confirm-release")
	taskID := confirmed["taskId"]
	if taskID == nil || view["followUpTaskId"] != taskID || confirmed["ownerStaffId"] != fundingTestID(12) {
		t.Fatalf("confirmation must reuse the published task and owner: %v %v", view, confirmed)
	}
	if _, replay := confirmRelease("confirm-release"); replay["commandId"] != confirmed["commandId"] {
		t.Fatalf("confirmation replay has a different receipt: %v", replay)
	}
	tasks, err := core.BeginFacility(ctx, db, a.FacilityID)
	if err != nil {
		t.Fatal(err)
	}
	defer tasks.Rollback()
	var deputy string
	var version int64
	err = tasks.QueryRowContext(ctx, `
		SELECT count(*) OVER (),escalation_owner_id,version FROM work_task
		WHERE booking_id=$1 AND requirement_kind IN ('patient_follow_up','displacement_follow_up')
	`, fundingTestID(60)).Scan(&count, &deputy, &version)
	if err != nil || count != 1 || deputy != fundingTestID(13) || version != 1 {
		t.Fatalf("release must have one task with the deputy as escalation owner: %d %s %d %v", count, deputy, version, err)
	}
	if err := tasks.Rollback(); err != nil {
		t.Fatal(err)
	}
	taskPath := "/tasks/" + taskID.(string) + "/actions"
	closeBody := `{"action":"resolve","reason":"hospital-follow-up/FU-62"}`
	closed := booker("POST", taskPath, closeBody, `"1"`, "witnessed-follow-up", 200)
	recovered := booker("POST", taskPath, closeBody, `"1"`, "witnessed-follow-up", 200)
	if closed["state"] != "resolved" || recovered["commandId"] != closed["commandId"] {
		t.Fatalf("failed to record and recover patient follow-up: %v %v", closed, recovered)
	}

	same := submit(11, "DR5", "same-release-new-file", false, "cancelled")
	runWorker()
	checkStatus(same.ImportID, "published", "", 11)
	if _, repeated := confirmRelease("confirm-same-release"); repeated["taskId"] != taskID || repeated["state"] != "resolved" {
		t.Fatalf("republishing a cancellation must preserve witnessed closure: %v", repeated)
	}
	reinstated := submit(12, "DR5", "reinstate-booking", false)
	runWorker()
	checkStatus(reinstated.ImportID, "published", "", 12)
	latest := submit(13, "DR5", "defer-reinstated-booking", false, "deferred")
	runWorker()
	checkStatus(latest.ImportID, "published", "", 13)
	if _, later := confirmRelease("confirm-later-release"); later["taskId"] != taskID || later["state"] != "open" || later["disposition"] != "deferred" {
		t.Fatalf("a later release must reopen the same task: %v", later)
	}
	history, err := core.BeginFacility(ctx, db, a.FacilityID)
	if err != nil {
		t.Fatal(err)
	}
	defer history.Rollback()
	var states string
	err = history.QueryRowContext(ctx, "SELECT string_agg(state,',' ORDER BY version) FROM task_revision WHERE task_id=$1", taskID).Scan(&states)
	if err != nil || states != "open,resolved,open" {
		t.Fatalf("release follow-up history = %q: %v", states, err)
	}

	if logout := call(httptest.NewRequest("POST", "/v1/logout", nil)); logout.Code != 204 {
		t.Fatalf("logout returned %d: %s", logout.Code, logout.Body)
	}
	if after := call(httptest.NewRequest("GET", "/v1/session", nil)); after.Code != 401 {
		t.Fatalf("revoked session returned %d: %s", after.Code, after.Body)
	}
}

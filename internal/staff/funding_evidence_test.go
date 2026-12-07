package staff

import (
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/nyashahama/casebaton/internal/staff/cases"
	"github.com/nyashahama/casebaton/internal/staff/core"
)

func fundingTestRequest(t *testing.T, name string, version int, body string) *http.Request {
	t.Helper()
	r := httptest.NewRequest("POST", "/cases/"+fundingTestID(40)+"/evidence", strings.NewReader(body)).WithContext(t.Context())
	r.SetPathValue("case", fundingTestID(40))
	r.Header.Set("Idempotency-Key", name)
	if version > 0 {
		r.Header.Set("If-Match", fmt.Sprintf("%q", fmt.Sprint(version)))
	}
	return r
}

func fundingTestReply(t *testing.T, db *sql.DB, actor core.Actor, fn func(*http.Request, *sql.Tx, core.Actor) (core.Reply, error), req *http.Request, want int) (core.Reply, map[string]any) {
	t.Helper()
	tx, err := core.BeginFacility(req.Context(), db, actor.FacilityID)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback()
	reply, err := fn(req, tx, actor)
	if e, ok := err.(core.RequestError); ok {
		if e.Status != want {
			t.Fatalf("response error = %v; want status %d", e, want)
		}
		return reply, map[string]any{"code": e.Code}
	}
	if err != nil || reply.Status != want {
		t.Fatalf("response = %+v, %v; want status %d", reply, err, want)
	}
	if err := tx.Commit(); err != nil {
		t.Fatal(err)
	}
	body, err := json.Marshal(reply.Body)
	if err != nil {
		t.Fatal(err)
	}
	var result map[string]any
	if err := json.Unmarshal(body, &result); err != nil {
		t.Fatal(err)
	}
	return reply, result
}

func fundingTestCase(t *testing.T, runtime *sql.DB, actor core.Actor) (core.Reply, map[string]any) {
	t.Helper()
	req := httptest.NewRequest("GET", "/cases/"+fundingTestID(40), nil).WithContext(t.Context())
	req.SetPathValue("case", fundingTestID(40))
	return fundingTestReply(t, runtime, actor, cases.CaseDetail, req, 200)
}

func fundingTestProof(t *testing.T, date, observed, ref string) string {
	t.Helper()
	return fmt.Sprintf(`{"kind":"funding","bookingId":%q,"status":"approved","issuer":"SCHEME","sourceRef":%q,"observedAt":%q,
		"scope":{"facilityId":"F1","planId":"A","providerId":"DR4","procedure":"CATARACT","side":"left","validFrom":%q,"validThrough":%q}}`,
		fundingTestID(60), ref, observed, date, date)
}

func TestFundingEvidenceSaveAndReceipt(t *testing.T) {
	admin, runtime := fundingTestDatabase(t)
	liaison := core.Actor{FacilityID: fundingTestID(1), FacilityCode: "F1", StaffID: fundingTestID(11)}
	clerk := core.Actor{FacilityID: fundingTestID(1), FacilityCode: "F1", StaffID: fundingTestID(10)}
	reply, detail := fundingTestCase(t, runtime, liaison)
	version := int(detail["caseVersion"].(float64))
	if reply.Header.Get("ETag") != fmt.Sprintf("%q", fmt.Sprint(version)) || detail["providerId"] != "DR4" {
		t.Fatalf("case detail and ETag: %v %v", detail, reply.Header)
	}
	_, clerkDetail := fundingTestCase(t, runtime, clerk)
	if len(clerkDetail["evidence"].([]any)) != 0 || len(detail["evidence"].([]any)) == 0 {
		t.Fatalf("incorrect evidence visibility for clerk and liaison: %v %v", clerkDetail, detail)
	}
	monday := detail["bookingDate"].(string)
	start, err := time.Parse(time.DateOnly, monday)
	if err != nil {
		t.Fatal(err)
	}
	wednesday := start.AddDate(0, 0, 2).Format(time.DateOnly)
	observed := time.Now().UTC().Add(-time.Minute).Format(time.RFC3339)
	fresh := fundingTestProof(t, monday, observed, "APP-91")
	stale := fundingTestProof(t, monday, time.Now().UTC().Add(-48*time.Hour).Format(time.RFC3339), "EXPIRED")

	fundingTestReply(t, runtime, liaison, cases.RecordEvidence, fundingTestRequest(t, "no-version", 0, fresh), 428)
	_, old := fundingTestReply(t, runtime, liaison, cases.RecordEvidence, fundingTestRequest(t, "stale-version", version-1, fresh), 412)
	if old["code"] != "version_changed" || old["currentVersion"] != float64(version) {
		t.Fatalf("stale save: %v", old)
	}
	_, expired := fundingTestReply(t, runtime, liaison, cases.RecordEvidence, fundingTestRequest(t, "expired", version, stale), 422)
	if expired["reason"] != "funding_observation_stale" {
		t.Fatalf("expired evidence: %v", expired)
	}
	wrongDay := fundingTestProof(t, wednesday, observed, "WED-91")
	_, wrong := fundingTestReply(t, runtime, liaison, cases.RecordEvidence, fundingTestRequest(t, "wednesday", version, wrongDay), 200)
	if wrong["taskState"] != "open" || wrong["fundingStatus"] != "needs_verification" || wrong["caseVersion"] != float64(version+1) {
		t.Fatalf("Wednesday evidence closed Monday's task: %v", wrong)
	}
	version++
	_, saved := fundingTestReply(t, runtime, liaison, cases.RecordEvidence, fundingTestRequest(t, "monday", version, fresh), 200)
	if saved["taskState"] != "resolved" || saved["fundingStatus"] != "verified" || saved["caseVersion"] != float64(version+1) {
		t.Fatalf("Monday evidence did not close the task: %v", saved)
	}
	_, retry := fundingTestReply(t, runtime, liaison, cases.RecordEvidence, fundingTestRequest(t, "monday", version, fresh), 200)
	if retry["commandId"] != saved["commandId"] || retry["evidenceId"] != saved["evidenceId"] {
		t.Fatalf("retry did not return original receipt: %v %v", saved, retry)
	}
	fundingTestReply(t, runtime, liaison, cases.RecordEvidence, fundingTestRequest(t, "monday", version, wrongDay), 409)
	getReceipt := fundingTestRequest(t, "monday", 0, "")
	_, receipt := fundingTestReply(t, runtime, liaison, cases.FundingReceipt, getReceipt, 200)
	if receipt["commandId"] != saved["commandId"] {
		t.Fatalf("receipt lookup: %v", receipt)
	}
	if got := fundingTestCounts(t, admin); got != [3]int{2, 2, 2} {
		t.Fatalf("evidence, receipt and audit counts = %v", got)
	}

	fundingTestExec(t, admin, `UPDATE staff_grant SET revoked_at=now(),revoked_by=fixture.id(13)
		WHERE (facility_id,staff_id,capability)=(fixture.id(1),fixture.id(11),'verify_funding');`)
	fundingTestReply(t, runtime, liaison, cases.FundingReceipt, getReceipt, 403)
	fundingTestReply(t, runtime, liaison, cases.RecordEvidence, fundingTestRequest(t, "monday", version, fresh), 403)
	_, revoked := fundingTestCase(t, runtime, liaison)
	if len(revoked["evidence"].([]any)) != 0 {
		t.Fatalf("revoked liaison read funding proof: %v", revoked)
	}
}

func fundingTestCounts(t *testing.T, admin *sql.DB) [3]int {
	t.Helper()
	var counts [3]int
	err := admin.QueryRowContext(t.Context(), `SELECT
		(SELECT count(*) FROM casebaton.readiness_evidence WHERE item_ref IN ('APP-91','WED-91','EXPIRED')),
		(SELECT count(*) FROM casebaton.command_receipt WHERE operation='record_case_evidence'),
		(SELECT count(*) FROM casebaton.audit_event WHERE action='record_case_evidence')`).
		Scan(&counts[0], &counts[1], &counts[2])
	if err != nil {
		t.Fatal(err)
	}
	return counts
}

func TestFundingConcurrentRetry(t *testing.T) {
	admin, runtime := fundingTestDatabase(t)
	actor := core.Actor{FacilityID: fundingTestID(1), FacilityCode: "F1", StaffID: fundingTestID(11)}
	_, caseData := fundingTestCase(t, runtime, actor)
	version := int(caseData["caseVersion"].(float64))
	proof := fundingTestProof(t, caseData["bookingDate"].(string), time.Now().UTC().Add(-time.Minute).Format(time.RFC3339), "APP-91")

	ctx, cancel := context.WithTimeout(t.Context(), 10*time.Second)
	defer cancel()
	first, err := core.BeginFacility(ctx, runtime, actor.FacilityID)
	if err != nil {
		t.Fatal(err)
	}
	defer first.Rollback()
	makeRequest := func() *http.Request { return fundingTestRequest(t, "same-key", version, proof).WithContext(ctx) }
	saved, err := cases.RecordEvidence(makeRequest(), first, actor)
	if err != nil || saved.Status != 200 {
		t.Fatalf("first save: %v %v", saved, err)
	}

	second, err := core.BeginFacility(ctx, runtime, actor.FacilityID)
	if err != nil {
		t.Fatal(err)
	}
	defer second.Rollback()
	var secondPID int
	if err := second.QueryRowContext(ctx, "SELECT pg_backend_pid()").Scan(&secondPID); err != nil {
		t.Fatal(err)
	}
	type outcome struct {
		reply core.Reply
		err   error
	}
	result := make(chan outcome, 1)
	go func() {
		res, err := cases.RecordEvidence(makeRequest(), second, actor)
		result <- outcome{res, err}
	}()
	for {
		var waiting bool
		err := admin.QueryRowContext(ctx, `SELECT coalesce(wait_event_type='Lock' AND wait_event='advisory',false)
			FROM pg_stat_activity WHERE pid=$1`, secondPID).Scan(&waiting)
		if err != nil {
			t.Fatal(err)
		}
		if waiting {
			break
		}
		select {
		case early := <-result:
			t.Fatalf("retry did not wait for the original: %+v", early)
		case <-ctx.Done():
			t.Fatal(ctx.Err())
		case <-time.After(20 * time.Millisecond):
		}
	}
	if err := first.Commit(); err != nil {
		t.Fatal(err)
	}
	repeated := <-result
	if repeated.err != nil || repeated.reply.Status != 200 {
		t.Fatalf("concurrent replay: %+v", repeated)
	}
	want, _ := json.Marshal(saved.Body)
	got, _ := json.Marshal(repeated.reply.Body)
	if string(want) != string(got) {
		t.Fatalf("receipt differed after retry: %s != %s", want, got)
	}
	if err := second.Commit(); err != nil {
		t.Fatal(err)
	}
	if got := fundingTestCounts(t, admin); got != [3]int{1, 1, 1} {
		t.Fatalf("duplicate committed evidence, receipt or audit: %v", got)
	}
}

// The practice can change without revoking the old practice's grant.
func TestFundingPracticeChange(t *testing.T) {
	admin, runtime := fundingTestDatabase(t)
	actor := core.Actor{FacilityID: fundingTestID(1), FacilityCode: "F1", StaffID: fundingTestID(11)}
	fundingTestExec(t, admin, `INSERT INTO practice(facility_id,id,reference) VALUES(id(1),id(202),'OTHER-PRACTICE')`)
	ctx, cancel := context.WithTimeout(t.Context(), 10*time.Second)
	defer cancel()
	change, err := core.BeginFacility(ctx, admin, actor.FacilityID)
	if err != nil {
		t.Fatal(err)
	}
	defer change.Rollback()
	var blocker int
	if err := change.QueryRowContext(ctx, "SELECT pg_backend_pid()").Scan(&blocker); err != nil {
		t.Fatal(err)
	}
	if _, err := change.ExecContext(ctx, "UPDATE operative_case SET practice_id=$1 WHERE (facility_id,id)=($2,$3)",
		fundingTestID(202), actor.FacilityID, fundingTestID(40)); err != nil {
		t.Fatal(err)
	}

	reader, err := core.BeginFacility(ctx, runtime, actor.FacilityID)
	if err != nil {
		t.Fatal(err)
	}
	defer reader.Rollback()
	var readerPID int
	if err := reader.QueryRowContext(ctx, "SELECT pg_backend_pid()").Scan(&readerPID); err != nil {
		t.Fatal(err)
	}
	req := httptest.NewRequest("GET", "/cases/"+fundingTestID(40), nil).WithContext(ctx)
	req.SetPathValue("case", fundingTestID(40))
	result := make(chan error, 1)
	go func() {
		_, err := cases.CaseDetail(req, reader, actor)
		result <- err
	}()
	for {
		var waiting bool
		if err := admin.QueryRowContext(ctx, "SELECT $2::integer=ANY(pg_blocking_pids($1))", readerPID, blocker).Scan(&waiting); err != nil {
			t.Fatal(err)
		}
		if waiting {
			break
		}
		select {
		case early := <-result:
			t.Fatalf("reader did not hold for the pending practice change: %v", early)
		case <-ctx.Done():
			t.Fatal(ctx.Err())
		case <-time.After(20 * time.Millisecond):
		}
	}
	if err := change.Commit(); err != nil {
		t.Fatal(err)
	}
	select {
	case got := <-result:
		if e, ok := got.(core.RequestError); !ok || e.Status != 404 {
			t.Fatalf("old practice received access after reassignment: %v", got)
		}
	case <-ctx.Done():
		t.Fatal(ctx.Err())
	}
}

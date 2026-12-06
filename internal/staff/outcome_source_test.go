package staff

import (
	"context"
	"fmt"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func TestOpeningOutcomeSourceWitnessChecksScopeKindAndEpochLock(t *testing.T) {
	admin, runtime := fundingTestDatabase(t)
	happened := seedOutcomeCases(t, admin)
	fundingTestExec(t, admin, `
		INSERT INTO staff_grant (facility_id,staff_id,capability,role_code,scope_kind,source_id,granted_by,valid_from)
		VALUES (id(1),id(10),'record_outcome_observation','register_reviewer','source',id(22),id(13),now());
	`)
	clerk := openingTestCall(t, runtime, "clerk")
	path := "/sources/" + fundingTestID(22) + "/outcome-observations"
	body := fmt.Sprintf(`{"kind":"register","reference":"register/revision-001","observedAt":%q}`, happened.Add(time.Hour).Format(time.RFC3339Nano))
	openingTestCall(t, runtime, "liaison")("POST", path, body, "", "denied", 403)
	clerk("POST", "/sources/"+fundingTestID(55)+"/outcome-observations", body, "", "wrong-source", 403)
	clerk("POST", path, strings.Replace(body, "register\"", "roster\"", 1), "", "wrong-kind", 422)
	clerk("POST", path, strings.Replace(body, happened.Add(time.Hour).Format(time.RFC3339Nano), time.Now().Add(time.Hour).Format(time.RFC3339Nano), 1), "", "future", 422)
	seen := clerk("POST", path, body, "", "witness", 201)
	replay := clerk("POST", path, body, "", "witness", 201)
	if seen["sourceObservationId"] == nil || seen["sourceObservationId"] != replay["sourceObservationId"] ||
		seen["commandId"] != replay["commandId"] || seen["epochId"] != fundingTestID(23) {
		t.Fatalf("source witness and replay: %v %v", seen, replay)
	}
	clerk("POST", path, strings.Replace(body, "001", "002", 1), "", "witness", 409)
	receipt := staffTestRequest(t, runtime, "clerk")("GET", "/command-receipt", "", "", "witness", "record_outcome_observation")
	if receipt.Code != 200 || !strings.Contains(receipt.Body.String(), fmt.Sprint(seen["sourceObservationId"])) ||
		strings.Contains(receipt.Body.String(), "register/revision-001") {
		t.Fatalf("source receipt: %d %s", receipt.Code, receipt.Body)
	}
	var epoch, kind, actor string
	err := admin.QueryRowContext(t.Context(), `SELECT epoch_id,observation_kind,observed_by
		FROM casebaton.source_observation WHERE id=$1`, seen["sourceObservationId"]).Scan(&epoch, &kind, &actor)
	if err != nil || epoch != fundingTestID(23) || kind != "outcome_register" || actor != fundingTestID(10) {
		t.Fatalf("persisted source observation: %s %s %s %v", epoch, kind, actor, err)
	}

	caseID := fundingTestID(40)
	outcomePath := "/cases/" + caseID + "/outcomes"
	version := outcomeCaseVersion(t, runtime, "clerk", caseID)
	finance := financeTestBody(184, "wrong-witness", "collection", 100, happened.Format("2006-01-02"), nil)
	finance = strings.Replace(finance, fundingTestID(184), seen["sourceObservationId"].(string), 1)
	openingTestCall(t, runtime, "liaison")("POST", outcomePath, finance, version, "wrong-witness-kind", 422)
	register := strings.Replace(registerTestBody(180, happened, "completed"), fundingTestID(180), seen["sourceObservationId"].(string), 1)
	saved := clerk("POST", outcomePath, register, version, "performed-from-witness", 201)
	if saved["registerRevisionId"] == nil {
		t.Fatalf("direct source-to-register record: %v", saved)
	}

	// The witness must serialize with an operator retiring the active epoch.
	retire, err := admin.BeginTx(t.Context(), nil)
	if err != nil {
		t.Fatal(err)
	}
	defer retire.Rollback()
	var blocker int
	if err := retire.QueryRowContext(t.Context(), `SELECT pg_backend_pid()`).Scan(&blocker); err != nil {
		t.Fatal(err)
	}
	if _, err = retire.ExecContext(t.Context(), `UPDATE casebaton.source_epoch SET active=false WHERE id=fixture.id(23)`); err != nil {
		t.Fatal(err)
	}
	send := staffTestRequest(t, runtime, "clerk")
	response := make(chan *httptest.ResponseRecorder, 1)
	go func() { response <- send("POST", path, body, "", "racing-retirement", "") }()
	wait, cancel := context.WithTimeout(t.Context(), 3*time.Second)
	defer cancel()
	for {
		var waiting bool
		err := admin.QueryRowContext(wait, `SELECT EXISTS (
			SELECT FROM pg_stat_activity WHERE usename='casebaton_test_runtime' AND $1=ANY(pg_blocking_pids(pid))
		)`, blocker).Scan(&waiting)
		if err != nil {
			t.Fatal(err)
		}
		if waiting {
			break
		}
		select {
		case reply := <-response:
			t.Fatalf("source write did not wait for epoch retirement: %d %s", reply.Code, reply.Body)
		case <-wait.Done():
			t.Fatal("expected source write waiting for active epoch lock")
		case <-time.After(20 * time.Millisecond):
		}
	}
	if err := retire.Commit(); err != nil {
		t.Fatal(err)
	}
	select {
	case reply := <-response:
		if reply.Code != 409 || !strings.Contains(reply.Body.String(), "source_epoch_unavailable") {
			t.Fatalf("witness must reject a retired epoch: %d %s", reply.Code, reply.Body)
		}
	case <-wait.Done():
		t.Fatal("source write remained blocked after retirement committed")
	}
	clerk("POST", path, body, "", "witness", 201)
	fundingTestExec(t, admin, `UPDATE staff_grant SET revoked_at=clock_timestamp(),revoked_by=id(13)
		WHERE capability='record_outcome_observation';`)
	clerk("POST", path, body, "", "witness", 403)
	receipt = staffTestRequest(t, runtime, "clerk")("GET", "/command-receipt", "", "", "witness", "record_outcome_observation")
	if receipt.Code != 403 {
		t.Fatalf("revoked source receipt: %d %s", receipt.Code, receipt.Body)
	}
}

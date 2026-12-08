package staff

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"github.com/nyashahama/casebaton/internal/staff/offers"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"testing/fstest"

	"github.com/nyashahama/casebaton/internal/staff/core"
)

func TestSiteRequestLogAndAudit(t *testing.T) {
	admin, runtime := fundingTestDatabase(t)
	var records bytes.Buffer
	accounts := testStaffAccounts("clerk")
	handler := Handler(runtime, Site{FacilityID: fundingTestID(1), FacilityCode: "F1", Accounts: accounts, Logger: slog.New(slog.NewJSONHandler(&records, nil))}, fstest.MapFS{})
	send := staffHTTPTestClient(t, handler)
	cookie := signInTestStaff(t, send, "clerk", accounts["clerk"])
	var previous string
	for _, tc := range []struct {
		facility string
		status   int
		outcome  string
	}{{"F1", 200, "allowed"}, {"other", 404, "unavailable"}} {
		path := "/v1/facilities/" + tc.facility + "/cases/" + fundingTestID(40)
		records.Reset()
		req := httptest.NewRequest("GET", "http://localhost"+path+"?patient=private-query", nil)
		req.Header.Set("X-Request-ID", "private-caller-id")
		req.AddCookie(cookie)
		out := send(req)
		if out.Code != tc.status {
			t.Fatal(out.Code)
		}
		id := out.Header().Get("X-Request-ID")
		if !core.UUIDPattern.MatchString(id) || id == previous {
			t.Fatalf("invalid or reused request ID %q", id)
		}
		previous = id
		var record map[string]any
		if err := json.Unmarshal(bytes.TrimSpace(records.Bytes()), &record); err != nil {
			t.Fatal(err)
		}
		if record["request_id"] != id || record["facility"] != "F1" || record["staff_id"] != fundingTestID(10) || record["route"] != "GET /v1/facilities/{facility}/cases/{case}" || record["status"] != float64(out.Code) || record["duration_ms"] == nil {
			t.Errorf("request fields: %v", record)
		}
		for _, private := range []string{"private-query", "private-caller-id", cookie.Value, accounts["clerk"], fundingTestID(40)} {
			if strings.Contains(records.String(), private) {
				t.Fatal("private request data reached the service log")
			}
		}
		var count int
		err := admin.QueryRowContext(t.Context(), "SELECT count(*) FROM casebaton.audit_event WHERE facility_id=$1 AND principal_id=$2 AND request_id=$3 AND outcome=$4", fundingTestID(1), fundingTestID(10), id, tc.outcome).Scan(&count)
		if err != nil || count != 1 {
			t.Fatalf("audit events for request = %d, error %v", count, err)
		}
	}
}

func TestHTTPErrorEnvelopes(t *testing.T) {
	var records bytes.Buffer
	handler := Handler(nil, Site{Logger: slog.New(slog.NewJSONHandler(&records, nil))}, fstest.MapFS{})
	for _, tc := range []struct {
		method, path, origin, code string
		status                     int
	}{
		{"POST", "/v1/login", "https://example.invalid", "cross_origin_denied", 403},
		{"DELETE", "/v1/session", "", "method_not_allowed", 405},
		{"GET", "/v1/unknown", "", "not_found", 404},
		{"POST", "/staff", "", "method_not_allowed", 405},
		{"GET", "/staff", "", "staff_build_missing", 503},
		{"GET", "/assets/missing.js", "", "not_found", 404},
		{"GET", "/auth/missing", "", "not_found", 404},
	} {
		records.Reset()
		req := httptest.NewRequest(tc.method, "http://localhost"+tc.path, strings.NewReader("private-input-marker"))
		if tc.origin != "" {
			req.Header.Set("Origin", tc.origin)
		}
		out := httptest.NewRecorder()
		handler.ServeHTTP(out, req)
		if tc.origin != "" {
			var record map[string]any
			if err := json.Unmarshal(records.Bytes(), &record); err != nil {
				t.Fatal(err)
			}
			if record["route"] != "POST /v1/login" || record["code"] != tc.code || record["staff_id"] != nil || strings.Contains(records.String(), "private-input-marker") {
				t.Errorf("unexpected fields for blocked cross-origin request: %v", record)
			}
		}
		var problem struct{ Code string }
		if out.Code != tc.status || !strings.HasPrefix(out.Header().Get("Content-Type"), "application/json") || json.Unmarshal(out.Body.Bytes(), &problem) != nil || problem.Code != tc.code {
			t.Errorf("%s %s got %d %q %s", tc.method, tc.path, out.Code, out.Header().Get("Content-Type"), out.Body.String())
		}
		if tc.status == 405 && out.Header().Get("Allow") == "" {
			t.Error("missing Allow on", tc.path)
		}
	}
}

func TestSiteOutboxHealth(t *testing.T) {
	admin, runtime := fundingTestDatabase(t)
	journalDir := testBookingJournalDir(t)
	if err := os.WriteFile(filepath.Join(journalDir, "generation"), []byte("1\n"), 0600); err != nil {
		t.Fatal(err)
	}
	journal, err := offers.OpenBookingJournal(journalDir)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { journal.Close() })
	handler := Handler(runtime, Site{FacilityID: fundingTestID(1), FacilityCode: "F1", BookingJournal: journal}, fstest.MapFS{})
	get := func(path string, status int) string {
		out := httptest.NewRecorder()
		handler.ServeHTTP(out, httptest.NewRequest("GET", "http://localhost"+path, nil))
		if out.Code != status {
			t.Fatalf("%s returned %d, want %d: %s", path, out.Code, status, out.Body.String())
		}
		return out.Body.String()
	}
	assertMetrics := func(waiting, quarantined int, minAge, maxAge float64) {
		data := get("/internal/metrics", 200)
		for key, want := range map[string]int{"casebaton_outbox_waiting": waiting, "casebaton_outbox_quarantined": quarantined} {
			if !strings.Contains("\n"+data, "\n"+key+" "+fmt.Sprint(want)+"\n") {
				t.Errorf("missing %s=%d in %s", key, want, data)
			}
		}
		var age float64
		for line := range strings.SplitSeq(data, "\n") {
			if _, err := fmt.Sscanf(line, "casebaton_outbox_oldest_waiting_seconds %f", &age); err == nil {
				if age < minAge || age > maxAge {
					t.Errorf("oldest age %g outside %g..%g", age, minAge, maxAge)
				}
				return
			}
		}
		t.Error("missing oldest waiting age")
	}
	get("/livez", 200)
	get("/readyz", 200)
	assertMetrics(0, 0, 0, 0)
	fundingTestExec(t, admin, `
		INSERT INTO outbox_event(facility_id,event_type,envelope_version,aggregate_kind,aggregate_id,aggregate_version,correlation_id,payload,state,created_at,available_at,lease_owner,lease_until)
		SELECT id(1),kind,1,'test',gen_random_uuid(),1,gen_random_uuid(),'{}',state,now()-age,now()+due,
		       CASE WHEN state='leased' THEN id(10) END,CASE WHEN state='leased' THEN now()+due END
		FROM (VALUES ('email.work','pending',interval '15 minutes',interval '0'),
		             ('email.work','leased',interval '20 minutes',interval '-1 minute'),
		             ('email.work','leased',interval '35 minutes',interval '1 minute'),
		             ('email.work','pending',interval '45 minutes',interval '5 minutes'),
		             ('email.work','quarantined',interval '1 hour',interval '0'),
		             ('email.work','done',interval '2 hours',interval '0'),
		             ('unrelated','pending',interval '3 hours',interval '0')) AS jobs(kind,state,age,due);
		INSERT INTO outbox_event(facility_id,event_type,envelope_version,aggregate_kind,aggregate_id,aggregate_version,correlation_id,payload)
		VALUES (id(2),'email.work',1,'test',gen_random_uuid(),1,gen_random_uuid(),'{}')
	`)
	assertMetrics(2, 1, 1199, 1220)
	get("/readyz", 200)
	generation := filepath.Join(journalDir, "generation")
	if err := os.WriteFile(generation, []byte("unreadable generation"), 0600); err != nil {
		t.Fatal(err)
	}
	get("/livez", 200)
	get("/readyz", 503)
	assertMetrics(2, 1, 1199, 1220)
	if err := os.WriteFile(generation, []byte("2\n"), 0600); err != nil {
		t.Fatal(err)
	}
	get("/readyz", 200) // Recovery staff must still be able to sign in at the new generation.
	runtime.Close()
	get("/livez", 200)
	get("/readyz", 503)
	get("/internal/metrics", 503)
}

func TestSiteDisconnectedClientDoesNotCountAsServerFailure(t *testing.T) {
	_, runtime := fundingTestDatabase(t)
	for _, step := range []string{"query", "commit"} {
		t.Run(step, func(t *testing.T) {
			var records bytes.Buffer
			app := newServer(nil, Site{FacilityCode: "F1", Logger: slog.New(slog.NewJSONHandler(&records, nil))}, fstest.MapFS{})
			started, finished := make(chan struct{}), make(chan struct{})
			app.mux.HandleFunc("GET /wait", func(w http.ResponseWriter, r *http.Request) {
				tx, err := runtime.BeginTx(r.Context(), nil)
				if err != nil {
					t.Error(err)
					close(started)
					return
				}
				defer tx.Rollback()
				close(started)
				<-r.Context().Done()
				err = r.Context().Err()
				if step == "commit" {
					// database/sql can finish rollback before the handler tries to commit.
					_ = tx.Rollback()
					err = tx.Commit()
					if !errors.Is(err, sql.ErrTxDone) {
						t.Errorf("commit after rollback: %v", err)
					}
				}
				sendError(w, err)
			})
			service := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				app.ServeHTTP(w, r)
				close(finished)
			}))
			defer service.Close()
			ctx, cancel := context.WithCancel(t.Context())
			defer cancel()
			req, err := http.NewRequestWithContext(ctx, "GET", service.URL+"/wait", nil)
			if err != nil {
				t.Fatal(err)
			}
			done := make(chan error, 1)
			go func() {
				reply, err := service.Client().Do(req)
				if reply != nil {
					reply.Body.Close()
				}
				done <- err
			}()
			<-started
			cancel()
			if err := <-done; err == nil {
				t.Fatal("client received a response after disconnect")
			}
			<-finished
			var record map[string]any
			if err := json.Unmarshal(records.Bytes(), &record); err != nil {
				t.Fatal(err)
			}
			if record["outcome"] != "client_disconnected" || record["level"] != "INFO" || record["status"] != nil || record["route"] != "GET /wait" {
				t.Fatalf("disconnected request produced %v", record)
			}
		})
	}
}

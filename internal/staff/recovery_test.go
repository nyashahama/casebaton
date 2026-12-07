package staff

import (
	"database/sql"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
	"testing/fstest"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/stdlib"
	"github.com/nyashahama/casebaton/internal/staff/offers"
)

func TestOpeningRecoveryFencesOldSessionsAndLostEffects(t *testing.T) {
	admin, runtime := fundingTestDatabase(t)
	contact := patientContactPath(t, admin, runtime)
	move := strings.TrimSuffix(contact, "/patient-contact")
	fundingTestExec(t, admin, `
		INSERT INTO staff_grant (facility_id,staff_id,capability,role_code,scope_kind,granted_by,valid_from)
		SELECT id(1),id(12),cap,'theatre_recovery','facility',id(13),now()
		FROM (VALUES ('manage_recovery'),('issue_booking_instruction')) g(cap);
	`)
	dir := testBookingJournalDir(t)
	gen := filepath.Join(dir, "generation")
	if err := os.WriteFile(gen, []byte("1\n"), 0600); err != nil {
		t.Fatal(err)
	}
	journal, err := offers.OpenBookingJournal(dir)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { journal.Close() })
	site := Site{FacilityID: fundingTestID(1), FacilityCode: "F1", Accounts: testStaffAccounts("booker", "clerk"), BookingJournal: journal}
	// Follow the same pre-backup cookies when the running handler switches to the restored database.
	send := staffHTTPTestClient(t, Handler(runtime, site, fstest.MapFS{}))
	useCurrentDB := func(r *http.Request) *httptest.ResponseRecorder { return send(r) }
	old := recoveryTestSession(t, useCurrentDB, site, "booker")
	oldClerk := recoveryTestSession(t, useCurrentDB, site, "clerk")
	request := func(send staffTestSender, method, path, body, version, key, operation string, status int) map[string]any {
		t.Helper()
		reply := send(method, path, body, version, key, operation)
		if reply.Code != status {
			t.Fatalf("%s %s = %d, want %d: %s", method, path, reply.Code, status, reply.Body)
		}
		var result map[string]any
		if err := json.Unmarshal(reply.Body.Bytes(), &result); err != nil {
			t.Fatal(err)
		}
		return result
	}
	record := request(old, "GET", move, "", "", "", "", 200)
	common := time.Now().UTC()
	before := recoveryTestCounts(t, admin)
	restore := backupBeforeEffect(t)
	key := record["operationKey"].(string)
	issued := request(old, "POST", move+"/execution-instructions", "{}", "\"2\"", "lost-handoff", "", 201)
	if issued["instructionStatus"] != "issued" {
		t.Fatalf("source database did not record the handoff: %v", issued)
	}
	confirmContactMove(t, admin, runtime, contact)
	called := request(oldClerk, "POST", contact, patientContactBody(), `"3"`, "lost-call", "", 201)
	if called["contactStatus"] != "authorised" || called["instruction"] == nil {
		t.Fatalf("source database did not authorise patient contact: %v", called)
	}
	request(oldClerk, "POST", contact+"/"+called["attemptId"].(string)+"/outcomes",
		`{"outcome":"delivered","resultRef":"hospital/contact-record"}`, `"3"`, "contact-delivered", "", 201)
	if after := recoveryTestCounts(t, admin); after[2] != before[2]+2 || after[3] != before[3]+1 {
		t.Fatalf("source database did not persist both external effects: before %v, after %v", before, after)
	}

	restoreStart := time.Now()
	admin, runtime = restore()
	send = staffHTTPTestClient(t, Handler(runtime, site, fstest.MapFS{}))
	if actual := recoveryTestCounts(t, admin); actual != before {
		t.Fatalf("restored count or FK parity failed: before %v, restored %v", before, actual)
	}
	request(old, "GET", move, "", "", "", "", 200) // This same cookie was restored from the database.
	if err := os.WriteFile(gen, []byte("2\n"), 0600); err != nil {
		t.Fatal(err)
	}
	request(old, "POST", move+"/execution-instructions", "{}", `"2"`, "lost-handoff", "", 401)
	request(oldClerk, "POST", contact, patientContactBody(), `"3"`, "lost-call", "", 401)
	current := recoveryTestSession(t, send, site, "booker")
	currentClerk := recoveryTestSession(t, send, site, "clerk")
	fenced := request(current, "GET", "/recovery", "", "", "", "", 200)
	if fenced["effectsFenced"] != true || fenced["generation"] != float64(2) {
		t.Fatalf("recovery did not fence effects: %v", fenced)
	}
	verify := request(current, "POST", move+"/execution-instructions", "{}", "\"2\"", "retry-old", "", 201)
	if verify["instruction"] != nil || verify["instructionStatus"] != "verify_hospital_record" {
		t.Fatalf("restored handoff became actionable: %v", verify)
	}
	blocked := request(currentClerk, "POST", contact, patientContactBody(), `"2"`, "retry-before-review", "", 409)
	if blocked["code"] != "effects_fenced" {
		t.Fatalf("contact was not fenced: %v", blocked)
	}
	request(current, "POST", "/recovery/reviews", `{"commonPoint":"`+common.Format(time.RFC3339Nano)+`"}`, `"2"`, "scan", "", 201)
	status := request(current, "GET", "/recovery", "", "", "", "", 200)
	reviews := status["reviews"].([]any)
	want := map[string]string{"booking": key, "contact": strings.TrimPrefix(move, "/moves/")}
	if len(reviews) != len(want) {
		t.Fatalf("expected two locally missing effects, got %v", reviews)
	}
	proof := `{"sourceReviewRef":"checked the affected hospital lists and call records"}`
	request(current, "POST", "/recovery/releases", proof, `"2"`, "too-early", "", 409)
	for _, item := range reviews {
		review := item.(map[string]any)
		kind := review["kind"].(string)
		if review["effectKey"] != want[kind] || review["resolved"] != false {
			t.Fatalf("incorrect orphan review %v", review)
		}
		delete(want, kind)
		request(current, "POST", "/recovery/reviews/"+review["reviewId"].(string)+"/resolutions",
			`{"dispositionRef":"hospital/reconciled-witness"}`, `"1"`, "resolve-"+kind, "", 201)
	}
	request(current, "POST", "/recovery/releases", proof, `"2"`, "move-still-pending", "", 409)
	publishMoveDestination(t, admin, 50)
	request(current, "POST", move+"/reconciliations", readbackBody(t, admin, "confirmed", "released", "booked", 862, 863),
		`"2"`, "readback", "", 201)
	request(current, "POST", "/recovery/releases", proof, "\"2\"", "release", "", 201)
	after := request(current, "GET", "/recovery", "", "", "", "", 200)
	if after["effectsFenced"] != false {
		t.Fatalf("reviewed generation remains fenced: %v", after)
	}
	again := request(current, "POST", move+"/execution-instructions", "{}", "\"3\"", "after-review", "", 201)
	if again["instruction"] != nil {
		t.Fatalf("resolved effect replayed: %v", again)
	}
	replayed := request(currentClerk, "POST", contact, patientContactBody(), `"3"`, "lost-call", "", 201)
	if replayed["contactStatus"] != "verify_contact_record" || replayed["instruction"] != nil {
		t.Fatalf("reconciled patient call became actionable again: %v", replayed)
	}
	t.Logf("restored DB to safe service in %s; observed pre-loss snapshot age %s",
		time.Since(restoreStart).Round(time.Millisecond), restoreStart.Sub(common).Round(time.Millisecond))
}

func recoveryTestSession(t *testing.T, send func(*http.Request) *httptest.ResponseRecorder, site Site, actor string) staffTestSender {
	t.Helper()
	cookie := signInTestStaff(t, send, actor, site.Accounts[actor])
	return func(method, path, body, version, key, operation string) *httptest.ResponseRecorder {
		req := httptest.NewRequest(method, "http://localhost/v1/facilities/F1"+path, strings.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("X-CSRF-Token", csrfToken(cookie.Value))
		req.Header.Set("If-Match", version)
		req.Header.Set("Idempotency-Key", key)
		req.Header.Set("Command-Operation", operation)
		req.AddCookie(cookie)
		return send(req)
	}
}

func recoveryTestCounts(t *testing.T, db *sql.DB) [5]int {
	t.Helper()
	var totals [5]int
	err := db.QueryRowContext(t.Context(), `
		SELECT (SELECT count(*) FROM casebaton.booking_move),
		       (SELECT count(*) FROM casebaton.operative_case),
		       (SELECT count(*) FROM casebaton.effect_marker_reference),
		       (SELECT count(*) FROM casebaton.contact_attempt),
		       (SELECT count(*) FROM pg_constraint c JOIN pg_namespace n ON n.oid=c.connamespace
		          WHERE n.nspname='casebaton' AND contype='f' AND convalidated)
	`).Scan(&totals[0], &totals[1], &totals[2], &totals[3], &totals[4])
	if err != nil {
		t.Fatal(err)
	}
	return totals
}

// Restore a fresh copy inside the disposable test cluster. The journal stays outside the backup.
func backupBeforeEffect(t *testing.T) func() (*sql.DB, *sql.DB) {
	t.Helper()
	config, err := pgx.ParseConfig("")
	if err != nil || !strings.HasPrefix(config.Database, "funding_check_") || !filepath.IsAbs(config.Host) {
		t.Fatalf("recovery test requires the private fixture cluster: %v", err)
	}
	binDir := os.Getenv("THEATRE_PG_BIN")
	if binDir == "" {
		output, err := exec.CommandContext(t.Context(), "pg_config", "--bindir").Output()
		if err != nil {
			t.Fatal(err)
		}
		binDir = strings.TrimSpace(string(output))
	}
	run := func(name string, args ...string) {
		t.Helper()
		output, err := exec.CommandContext(t.Context(), filepath.Join(binDir, name), args...).CombinedOutput()
		if err != nil {
			t.Fatalf("%s failed: %v %s", name, err, output)
		}
	}
	if socket := os.Getenv("CASEBATON_RECOVERY_TARGET_SOCKET"); socket != "" {
		return backupEncryptedFixture(t, config, socket)
	}
	backup := filepath.Join(t.TempDir(), "before-effect.dump")
	run("pg_dump", "--format=custom", "--file="+backup)
	return func() (*sql.DB, *sql.DB) {
		t.Helper()
		copied := config.Database + "_recovered"
		run("createdb", "--maintenance-db=postgres", "--template=template0", copied)
		run("pg_restore", "--exit-on-error", "--dbname="+copied, backup)
		config.Database = copied
		return recoveryTestConnections(t, config)
	}
}

// The deployment drill drives both application effects through the real encrypted backup commands.
func backupEncryptedFixture(t *testing.T, config *pgx.ConnConfig, socket string) func() (*sql.DB, *sql.DB) {
	t.Helper()
	deploy := os.Getenv("CASEBATON_RECOVERY_DEPLOY")
	tag := os.Getenv("CASEBATON_BACKUP_TAG")
	if !filepath.IsAbs(socket) || socket == config.Host || !filepath.IsAbs(deploy) || tag == "" {
		t.Fatal("encrypted fixture requires a distinct private target socket, deploy path and backup tag")
	}
	run := func(env []string, name string, args ...string) []byte {
		t.Helper()
		cmd := exec.CommandContext(t.Context(), name, args...)
		cmd.Env = env
		output, err := cmd.CombinedOutput()
		if err != nil {
			t.Fatalf("%s failed: %v %s", filepath.Base(name), err, output)
		}
		return output
	}
	env := os.Environ()
	run(env, filepath.Join(deploy, "backup.sh"), "logical")
	var saved []struct{ ID string }
	snapshots := run(env, "restic", "snapshots", "--json", "--tag", tag+"-logical")
	if err := json.Unmarshal(snapshots, &saved); err != nil || len(saved) != 1 {
		t.Fatalf("expected one encrypted backup snapshot: %v", err)
	}
	return func() (*sql.DB, *sql.DB) {
		t.Helper()
		target := config.Copy()
		target.Host = socket
		run(append(env, "PGHOST="+socket), filepath.Join(deploy, "restore-backup.sh"), "logical", saved[0].ID)
		return recoveryTestConnections(t, target)
	}
}

func recoveryTestConnections(t *testing.T, config *pgx.ConnConfig) (*sql.DB, *sql.DB) {
	t.Helper()
	admin := stdlib.OpenDB(*config)
	runtime := config.Copy()
	runtime.User = "casebaton_test_runtime"
	app := stdlib.OpenDB(*runtime)
	t.Cleanup(func() { app.Close(); admin.Close() })
	return admin, app
}

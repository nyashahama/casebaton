package staff

import (
	"database/sql"
	"encoding/json"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/stdlib"

	"github.com/nyashahama/casebaton/internal/staff/offers"
)

func TestOpeningRecoveryFencesOldSessionsAndLostEffects(t *testing.T) {
	admin, runtime := fundingTestDatabase(t)
	path := submittedMoveForReadback(t, admin, runtime)
	move := strings.TrimSuffix(path, "/reconciliations")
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
	site := Site{FacilityID: fundingTestID(1), FacilityCode: "F1", Accounts: map[string]string{"booker": "fixture-only"}, BookingJournal: journal}
	old := staffTestRequestForSite(t, runtime, "booker", site)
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
	common := time.Now().UTC().Format(time.RFC3339Nano)
	restore := backupBeforeEffect(t)
	key := record["operationKey"].(string)
	issued := request(old, "POST", move+"/execution-instructions", "{}", "\"2\"", "lost-handoff", "", 201)
	if issued["instructionStatus"] != "issued" {
		t.Fatalf("source database did not record the handoff: %v", issued)
	}
	admin, runtime = restore()
	var savedMarkers int
	if err := admin.QueryRowContext(t.Context(), "SELECT count(*) FROM casebaton.effect_marker_reference").Scan(&savedMarkers); err != nil || savedMarkers != 0 {
		t.Fatalf("restored backup still contains the later effect record: %d %v", savedMarkers, err)
	}
	if err := os.WriteFile(gen, []byte("2\n"), 0600); err != nil {
		t.Fatal(err)
	}
	request(old, "GET", move, "", "", "", "", 401)
	current := staffTestRequestForSite(t, runtime, "booker", site)
	fenced := request(current, "GET", "/recovery", "", "", "", "", 200)
	if fenced["effectsFenced"] != true || fenced["generation"] != float64(2) {
		t.Fatalf("recovery did not fence effects: %v", fenced)
	}
	verify := request(current, "POST", move+"/execution-instructions", "{}", "\"2\"", "retry-old", "", 201)
	if verify["instruction"] != nil || verify["instructionStatus"] != "verify_hospital_record" {
		t.Fatalf("restored handoff became actionable: %v", verify)
	}
	request(current, "POST", "/recovery/reviews", `{"commonPoint":"`+common+`"}`, "\"2\"", "scan", "", 201)
	status := request(current, "GET", "/recovery", "", "", "", "", 200)
	reviews := status["reviews"].([]any)
	if len(reviews) != 1 || reviews[0].(map[string]any)["effectKey"] != key {
		t.Fatalf("lost local record was not found: %v", status)
	}
	review := reviews[0].(map[string]any)["reviewId"].(string)
	proof := `{"sourceReviewRef":"checked the affected hospital lists"}`
	request(current, "POST", "/recovery/releases", proof, "\"2\"", "too-early", "", 409)
	request(current, "POST", "/recovery/reviews/"+review+"/resolutions", `{"dispositionRef":"hospital/definitive-refusal"}`, "\"1\"", "resolve", "", 201)
	request(current, "POST", "/recovery/releases", proof, "\"2\"", "move-still-pending", "", 409)
	request(current, "POST", path, readbackBody(t, admin, "not_applied", "booked", "vacant", 71, 0), "\"2\"", "readback", "", 201)
	request(current, "POST", "/recovery/releases", proof, "\"2\"", "release", "", 201)
	after := request(current, "GET", "/recovery", "", "", "", "", 200)
	if after["effectsFenced"] != false {
		t.Fatalf("reviewed generation remains fenced: %v", after)
	}
	again := request(current, "POST", move+"/execution-instructions", "{}", "\"3\"", "after-review", "", 201)
	if again["instruction"] != nil {
		t.Fatalf("resolved effect replayed: %v", again)
	}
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
	backup := filepath.Join(t.TempDir(), "before-effect.dump")
	run("pg_dump", "--format=custom", "--file="+backup)
	return func() (*sql.DB, *sql.DB) {
		t.Helper()
		copied := config.Database + "_recovered"
		run("createdb", "--maintenance-db=postgres", "--template=template0", copied)
		run("pg_restore", "--exit-on-error", "--dbname="+copied, backup)
		config.Database = copied
		admin := stdlib.OpenDB(*config)
		config.User = "casebaton_test_runtime"
		app := stdlib.OpenDB(*config)
		t.Cleanup(func() { app.Close(); admin.Close() })
		return admin, app
	}
}

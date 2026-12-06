package migrate

import (
	"context"
	"database/sql"
	"os"
	"slices"
	"strings"
	"testing"
	"testing/fstest"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/stdlib"
)

func TestMigrationSequence(t *testing.T) {
	// The examples cover a bad separator, a missing first file, and a missing number.
	for _, name := range []string{"001_bad-name.sql", "002_gap.sql", "not_versioned.sql"} {
		t.Run(name, func(t *testing.T) {
			files := fstest.MapFS{name: {Data: []byte("SELECT 1;")}}
			if _, err := readMigrations(files); err == nil {
				t.Fatal("invalid migration sequence was accepted")
			}
		})
	}
	if _, err := readMigrations(fstest.MapFS{}); err == nil {
		t.Fatal("empty migration sequence was accepted")
	}
}

func TestApply(t *testing.T) {
	db, ctx := testDatabase(t, "migration_history")
	first := migrationFiles("CREATE TABLE example (id integer PRIMARY KEY); INSERT INTO example VALUES (7);")
	want := []string{"001_init.sql"}
	if applied, err := Apply(ctx, db, first); err != nil || !slices.Equal(applied, want) {
		t.Fatalf("first migration = %v, %v; want %v", applied, err, want)
	}
	if applied, err := Apply(ctx, db, first); err != nil || len(applied) != 0 {
		t.Fatalf("second run = %v, %v; want no new migrations", applied, err)
	}

	// Keep the first file byte for byte. Add a second file and check the original row.
	next := migrationFiles(string(first["001_init.sql"].Data))
	next["002_upgrade.sql"] = &fstest.MapFile{Data: []byte("ALTER TABLE example ADD COLUMN active boolean NOT NULL DEFAULT true;")}
	if applied, err := Apply(ctx, db, next); err != nil || !slices.Equal(applied, []string{"002_upgrade.sql"}) {
		t.Fatalf("upgrade = %v, %v", applied, err)
	}
	if count := scalar(t, db, ctx, "SELECT count(*) FROM example WHERE id = 7 AND active"); count != 1 {
		t.Fatalf("upgrade preserved %d rows; want 1", count)
	}

	// Try to change the contents, change the name, or remove an applied file.
	for reason, files := range map[string]fstest.MapFS{
		"changed SQL":  migrationFiles("CREATE TABLE changed (id integer PRIMARY KEY);"),
		"changed name": {"001_other.sql": first["001_init.sql"]},
		"missing file": first,
	} {
		if _, err := Apply(ctx, db, files); err == nil || !strings.Contains(err.Error(), "migration history") {
			t.Errorf("%s returned %v; want a migration history error", reason, err)
		}
	}
	if count := scalar(t, db, ctx, "SELECT count(*) FROM public.schema_migrations"); count != 2 {
		t.Fatalf("ledger has %d rows; want 2", count)
	}
}

func TestApplyRollsBackPendingMigrations(t *testing.T) {
	db, ctx := testDatabase(t, "migration_rollback")
	first := migrationFiles("CREATE TABLE example (id integer PRIMARY KEY); INSERT INTO example VALUES (7);")
	if _, err := Apply(ctx, db, first); err != nil {
		t.Fatal(err)
	}

	// A SQL error and an early COMMIT must both roll back the new batch.
	for name, ending := range map[string]string{
		"sql error":    "SELECT 1 / 0;",
		"early commit": "COMMIT;",
	} {
		t.Run(name, func(t *testing.T) {
			pending := migrationFiles(string(first["001_init.sql"].Data))
			pending["002_write.sql"] = &fstest.MapFile{Data: []byte("INSERT INTO example VALUES (8);")}
			pending["003_fail.sql"] = &fstest.MapFile{Data: []byte("CREATE TABLE partial (id integer); " + ending)}
			if _, err := Apply(ctx, db, pending); err == nil || !strings.Contains(err.Error(), "003_fail.sql") {
				t.Fatalf("failed migration returned %v; want an error for 003_fail.sql", err)
			}
			// Keep the earlier commit. Reject every row, table, and ledger entry in the new batch.
			if count := scalar(t, db, ctx, "SELECT count(*) FROM example WHERE id = 7"); count != 1 {
				t.Fatalf("pre-existing rows = %d; want 1", count)
			}
			if count := scalar(t, db, ctx, "SELECT count(*) FROM example WHERE id = 8"); count != 0 {
				t.Fatalf("rows from pending migration = %d; want 0", count)
			}
			if count := scalar(t, db, ctx, "SELECT count(*) FROM pg_catalog.pg_class WHERE oid = to_regclass('public.partial')"); count != 0 {
				t.Fatalf("tables from failed migration = %d; want 0", count)
			}
			if count := scalar(t, db, ctx, "SELECT count(*) FROM public.schema_migrations"); count != 1 {
				t.Fatalf("ledger has %d rows; want 1", count)
			}
		})
	}
}

func TestConcurrentApplySerializes(t *testing.T) {
	db, ctx := testDatabase(t, "migration_lock")
	blocker, err := db.BeginTx(ctx, nil)
	if err != nil {
		t.Fatal(err)
	}
	defer blocker.Rollback()
	// This test-only lock pauses the first runner inside its SQL file.
	if _, err := blocker.ExecContext(ctx, "SELECT pg_advisory_xact_lock(4932)"); err != nil {
		t.Fatal(err)
	}

	files := migrationFiles("SELECT pg_advisory_xact_lock(4932); CREATE TABLE example (id integer PRIMARY KEY);")
	type result struct {
		applied []string
		err     error
	}
	// Buffer both results so a runner can finish while the test checks the lock table.
	results := make(chan result, 2)
	run := func() {
		applied, err := Apply(ctx, db, files)
		results <- result{applied, err}
	}
	// Check real PostgreSQL lock waits. The timer only spaces out the checks.
	waitForBlocked := func(want int) {
		t.Helper()
		for {
			if count := scalar(t, db, ctx, "SELECT count(*) FROM pg_locks WHERE locktype = 'advisory' AND NOT granted AND database = (SELECT oid FROM pg_database WHERE datname = current_database())"); count == want {
				return
			}
			select {
			case early := <-results:
				t.Fatalf("runner finished before the blocker released: %+v", early)
			case <-ctx.Done():
				t.Fatal(ctx.Err())
			case <-time.After(20 * time.Millisecond):
			}
		}
	}
	// The first runner waits on the test lock. The next waits on the migration lock.
	go run()
	waitForBlocked(1)
	go run()
	waitForBlocked(2)
	if err := blocker.Commit(); err != nil {
		t.Fatal(err)
	}

	appliedCount := 0
	for range 2 {
		select {
		case got := <-results:
			if got.err != nil {
				t.Fatal(got.err)
			}
			appliedCount += len(got.applied)
		case <-ctx.Done():
			t.Fatal(ctx.Err())
		}
	}
	// After release, only one runner should have applied the file.
	if appliedCount != 1 {
		t.Fatalf("concurrent runs applied %d migrations; want 1", appliedCount)
	}
}

// migrationFiles builds a one-file release in memory for a test.
func migrationFiles(body string) fstest.MapFS {
	return fstest.MapFS{"001_init.sql": {Data: []byte(body)}}
}

func testDatabase(t *testing.T, name string) (*sql.DB, context.Context) {
	t.Helper()
	// The test helper sets this flag when the disposable server is ready.
	if os.Getenv("CASEBATON_MIGRATION_TEST") != "1" {
		t.Skip("run make test for a disposable PostgreSQL database")
	}

	// Bound each test so a broken lock cannot hang the suite.
	ctx, cancel := context.WithTimeout(t.Context(), 10*time.Second)
	t.Cleanup(cancel)
	admin, err := sql.Open("pgx", "")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { admin.Close() })
	if _, err := admin.ExecContext(ctx, "CREATE DATABASE "+name); err != nil {
		t.Fatal(err)
	}
	config, err := pgx.ParseConfig("")
	if err != nil {
		t.Fatal(err)
	}
	// Use the same test server with a new database for each test.
	config.Database = name
	db := stdlib.OpenDB(*config)
	t.Cleanup(func() { db.Close() })
	return db, ctx
}

// scalar reads a single integer, such as a row or lock count.
func scalar(t *testing.T, db *sql.DB, ctx context.Context, query string) int {
	t.Helper()
	var count int
	if err := db.QueryRowContext(ctx, query).Scan(&count); err != nil {
		t.Fatal(err)
	}
	return count
}

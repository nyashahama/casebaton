// Package migrate applies CaseBaton's forward-only PostgreSQL migrations.
package migrate

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"errors"
	"fmt"
	"io/fs"
	"regexp"
	"strings"

	"github.com/jackc/pgx/v5/pgconn"
)

// Every CaseBaton migrator in a database uses this lock key.
// The hex digits spell the first eight letters of CASEBATON.
const migrationLock int64 = 0x434153454241544f

// Require three digits followed by a lowercase name, such as 001_create_cases.sql.
var migrationFilename = regexp.MustCompile(`^[0-9]{3}_[a-z0-9]+(?:_[a-z0-9]+)*\.sql$`)

// A migration keeps its SQL and the hash of the original bytes for the ledger.
type migration struct {
	name     string
	body     string
	checksum string
}

// readMigrations loads the files in order and hashes each one for the ledger.
func readMigrations(files fs.FS) ([]migration, error) {
	// Glob sorts names. The three-digit prefixes put them in migration order.
	names, err := fs.Glob(files, "*.sql")
	if err != nil {
		return nil, fmt.Errorf("list migrations: %w", err)
	}
	if len(names) == 0 {
		return nil, errors.New("no migrations supplied")
	}

	migrations := make([]migration, 0, len(names))
	for i, name := range names {
		// The slice starts at zero. File numbers start at one and have no gaps.
		prefix := fmt.Sprintf("%03d_", i+1)
		if !migrationFilename.MatchString(name) || !strings.HasPrefix(name, prefix) {
			return nil, fmt.Errorf("migration %q must follow the pattern %sname.sql", name, prefix)
		}
		body, err := fs.ReadFile(files, name)
		if err != nil {
			return nil, fmt.Errorf("read migration %q: %w", name, err)
		}
		// Trim only to check for a blank file. Keep the original bytes for the hash.
		if strings.TrimSpace(string(body)) == "" {
			return nil, fmt.Errorf("migration %q is empty", name)
		}
		migrations = append(migrations, migration{name, string(body), fmt.Sprintf("%x", sha256.Sum256(body))})
	}
	return migrations, nil
}

// Apply checks the ledger and runs any new SQL in one transaction.
// It returns the new filenames after the transaction commits.
func Apply(ctx context.Context, db *sql.DB, files fs.FS) ([]string, error) {
	migrations, err := readMigrations(files)
	if err != nil {
		return nil, err
	}

	// Read Committed sees changes another runner made before it released the lock.
	tx, err := db.BeginTx(ctx, &sql.TxOptions{Isolation: sql.LevelReadCommitted})
	if err != nil {
		return nil, databaseError("begin migration transaction", err)
	}
	// Roll back on any early return. After Commit, this has no effect.
	defer tx.Rollback()

	// Lock before reading the ledger. PostgreSQL releases the lock when the transaction ends.
	if _, err := tx.ExecContext(ctx, "SELECT pg_catalog.pg_advisory_xact_lock($1)", migrationLock); err != nil {
		return nil, databaseError("acquire migration lock", err)
	}
	// Start in public for this transaction. A migration can choose its own schema.
	if _, err := tx.ExecContext(ctx, "SET LOCAL search_path TO public"); err != nil {
		return nil, databaseError("set migration search path", err)
	}
	// A fresh database needs a ledger before the runner can record its first file.
	if _, err := tx.ExecContext(ctx, `
		CREATE TABLE IF NOT EXISTS public.schema_migrations (
			version integer PRIMARY KEY,
			name text NOT NULL,
			checksum text NOT NULL,
			applied_at timestamptz NOT NULL DEFAULT statement_timestamp()
		)
	`); err != nil {
		return nil, databaseError("create migration ledger", err)
	}

	applied, err := appliedPrefix(ctx, tx, migrations)
	if err != nil {
		return nil, err
	}
	// Skip the files already recorded in order at the start of the release.
	pending := migrations[applied:]
	committed := make([]string, 0, len(pending))
	for i, entry := range pending {
		// PostgreSQL quotes the file and runs it inside a DO block.
		// The block stops a file from committing or rolling back this transaction.
		var command string
		err := tx.QueryRowContext(ctx, `
			SELECT pg_catalog.format('DO %L', pg_catalog.format('BEGIN EXECUTE %L; END', $1::text))
		`, entry.body).Scan(&command)
		if err != nil {
			return nil, databaseError("prepare "+entry.name, err)
		}
		if _, err := tx.ExecContext(ctx, command); err != nil {
			return nil, databaseError("apply "+entry.name, err)
		}
		// Record the file in the same transaction as its SQL.
		// Add one because i counts from zero within the pending files.
		if _, err := tx.ExecContext(ctx, `
			INSERT INTO public.schema_migrations (version, name, checksum) VALUES ($1, $2, $3)
		`, applied+i+1, entry.name, entry.checksum); err != nil {
			return nil, databaseError("record "+entry.name, err)
		}
		committed = append(committed, entry.name)
	}
	if err := tx.Commit(); err != nil {
		return nil, databaseError("commit migrations", err)
	}
	return committed, nil
}

// appliedPrefix counts the files at the start of this release that match the ledger.
func appliedPrefix(ctx context.Context, tx *sql.Tx, migrations []migration) (int, error) {
	rows, err := tx.QueryContext(ctx, "SELECT version, name, checksum FROM public.schema_migrations ORDER BY version")
	if err != nil {
		return 0, databaseError("read migration ledger", err)
	}
	defer rows.Close()

	applied := 0
	for rows.Next() {
		var version int
		var name, checksum string
		if err := rows.Scan(&version, &name, &checksum); err != nil {
			return 0, databaseError("read migration ledger row", err)
		}
		// Reject a missing, renamed, changed, or out-of-order file.
		if applied >= len(migrations) || version != applied+1 || name != migrations[applied].name || checksum != migrations[applied].checksum {
			return 0, fmt.Errorf("migration history differs from this release at version %03d", applied+1)
		}
		applied++
	}
	if err := rows.Err(); err != nil {
		return 0, databaseError("read migration ledger", err)
	}
	return applied, nil
}

// databaseError names the failed step. The full database message can contain private data.
func databaseError(operation string, err error) error {
	var pgErr *pgconn.PgError
	switch {
	case errors.As(err, &pgErr):
		return fmt.Errorf("%s failed (SQLSTATE %s)", operation, pgErr.Code)
	case errors.Is(err, context.Canceled), errors.Is(err, context.DeadlineExceeded):
		return fmt.Errorf("%s: %w", operation, err)
	default:
		return fmt.Errorf("%s failed", operation)
	}
}

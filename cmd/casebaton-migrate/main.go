// casebaton-migrate validates and applies the schema for one explicit database.
package main

import (
	"context"
	"errors"
	"fmt"
	"io"
	"os"
	"os/signal"
	"runtime"
	"strings"
	"syscall"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/stdlib"

	"github.com/nyashahama/casebaton/db"
	"github.com/nyashahama/casebaton/internal/migrate"
)

// make build sets revision to the Git commit. It adds -dirty for local changes.
var revision = "unknown"

func main() {
	// Ctrl+C and shutdown signals cancel the open migration transaction.
	ctx, cancel := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	// Skip the program name so args[0] in run is the command the user typed.
	err := run(ctx, os.Args[1:], os.Stdout)
	cancel()
	if err != nil {
		fmt.Fprintln(os.Stderr, "casebaton-migrate:", err)
		os.Exit(1)
	}
}

// run handles one command. Main prints any error and sets the exit code.
func run(ctx context.Context, args []string, output io.Writer) error {
	const usage = "usage: casebaton-migrate up | provision PROFILE.json | --version"
	if len(args) == 0 || (args[0] == "provision" && len(args) != 2) || (args[0] != "provision" && len(args) != 1) {
		return errors.New(usage)
	}
	switch args[0] {
	case "--version":
		// Version output works before a database exists.
		fmt.Fprintln(output, "casebaton-migrate", revision, runtime.Version())
		return nil
	case "up", "provision":
	default:
		return errors.New(usage)
	}

	// A service file can override the database named by the caller.
	if os.Getenv("PGSERVICE") != "" {
		return errors.New("unset PGSERVICE and specify the migration target explicitly")
	}
	// Require all four settings so pgx knows exactly which database and login to use.
	for _, name := range []string{"PGHOST", "PGPORT", "PGUSER", "PGDATABASE"} {
		if strings.TrimSpace(os.Getenv(name)) == "" {
			return errors.New("set PGHOST, PGPORT, PGUSER and PGDATABASE explicitly")
		}
	}
	// An empty connection string tells pgx to read the PG settings from the environment.
	config, err := pgx.ParseConfig("")
	if err != nil {
		// The original error can include connection settings.
		return errors.New("invalid PostgreSQL configuration")
	}
	database := stdlib.OpenDB(*config)
	defer database.Close()

	if args[0] == "provision" {
		if err := provision(ctx, database, args[1]); err != nil {
			return err
		}
		fmt.Fprintln(output, "Facility profile applied.")
		return nil
	}
	// The release contains the SQL. It can run outside the source checkout.
	files, err := db.Migrations()
	if err != nil {
		return err
	}
	applied, err := migrate.Apply(ctx, database, files)
	if err != nil {
		return err
	}
	if len(applied) == 0 {
		fmt.Fprintln(output, "Schema is current.")
	}
	// Report a file only after its changes and history have committed.
	for _, name := range applied {
		fmt.Fprintln(output, "Applied", name)
	}
	return nil
}

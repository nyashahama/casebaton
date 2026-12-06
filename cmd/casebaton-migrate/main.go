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

// Set by make build for normal checkouts and linked worktrees.
var revision = "unknown"

func main() {
	ctx, cancel := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	err := run(ctx, os.Args[1:], os.Stdout)
	cancel()
	if err != nil {
		fmt.Fprintln(os.Stderr, "casebaton-migrate:", err)
		os.Exit(1)
	}
}

func run(ctx context.Context, args []string, output io.Writer) error {
	const usage = "usage: casebaton-migrate up | --version"
	if len(args) != 1 {
		return errors.New(usage)
	}
	switch args[0] {
	case "--version":
		fmt.Fprintln(output, "casebaton-migrate", revision, runtime.Version())
		return nil
	case "up":
	default:
		return errors.New(usage)
	}

	if os.Getenv("PGSERVICE") != "" {
		return errors.New("unset PGSERVICE and specify the migration target explicitly")
	}
	for _, name := range []string{"PGHOST", "PGPORT", "PGUSER", "PGDATABASE"} {
		if strings.TrimSpace(os.Getenv(name)) == "" {
			return errors.New("set PGHOST, PGPORT, PGUSER and PGDATABASE explicitly")
		}
	}
	config, err := pgx.ParseConfig("")
	if err != nil {
		return errors.New("invalid PostgreSQL configuration")
	}
	database := stdlib.OpenDB(*config)
	defer database.Close()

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
	for _, name := range applied {
		fmt.Fprintln(output, "Applied", name)
	}
	return nil
}

package main

import (
	"io"
	"strings"
	"testing"
)

func TestRunRequiresExplicitTarget(t *testing.T) {
	// Clear settings from the test environment so no database can be picked by accident.
	for _, name := range []string{"PGHOST", "PGPORT", "PGUSER", "PGDATABASE", "PGSERVICE"} {
		t.Setenv(name, "")
	}
	err := run(t.Context(), []string{"up"}, io.Discard)
	if err == nil || !strings.Contains(err.Error(), "PGHOST, PGPORT, PGUSER and PGDATABASE") {
		t.Fatalf("unspecified target returned %v; want explicit config error", err)
	}
}

func TestRunRejectsConnectionOverrides(t *testing.T) {
	// Supply a complete target so only the service override causes the failure.
	t.Setenv("PGHOST", "/tmp/casebaton-example")
	t.Setenv("PGPORT", "5432")
	t.Setenv("PGUSER", "migrator")
	t.Setenv("PGDATABASE", "casebaton_example")
	t.Setenv("PGSERVICE", "unintended")
	err := run(t.Context(), []string{"up"}, io.Discard)
	if err == nil || !strings.Contains(err.Error(), "PGSERVICE") {
		t.Fatalf("service override returned %v; want explicit service error", err)
	}
}

//go:build staffui

package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"log/slog"
	"strings"
	"testing"
)

func TestFacilityWorkerErrorOmitsProviderText(t *testing.T) {
	var output bytes.Buffer
	previous := slog.Default()
	t.Cleanup(func() { slog.SetDefault(previous) })
	slog.SetDefault(slog.New(slog.NewJSONHandler(&output, nil)))
	logWorkerError(t.Context(), "mail_delivery", "test-facility", errors.New("SMTP private-patient@example.invalid"))
	var fields map[string]any
	if err := json.Unmarshal(output.Bytes(), &fields); err != nil {
		t.Fatal(err)
	}
	if fields["worker"] != "mail_delivery" || fields["facility_id"] != "test-facility" || fields["error_type"] == nil || strings.Contains(output.String(), "private-patient") {
		t.Fatalf("unexpected worker log %s", output.String())
	}
}

func TestFacilityStartupDoesNotLogProviderDiagnostics(t *testing.T) {
	var output bytes.Buffer
	previous := slog.Default()
	t.Cleanup(func() { slog.SetDefault(previous) })
	slog.SetDefault(slog.New(slog.NewJSONHandler(&output, nil)))
	logStartupError(errors.New("remote server mentioned private-patient@example.invalid"))
	if strings.Contains(output.String(), "private-patient") {
		t.Fatal("upstream details entered startup logs")
	}
	output.Reset()
	logStartupError(startupHint("choose a loopback IP and port"))
	if !strings.Contains(output.String(), "choose a loopback IP and port") {
		t.Fatal("missing operator configuration hint")
	}
}

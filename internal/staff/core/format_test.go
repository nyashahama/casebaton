package core

import (
	"strings"
	"testing"
	"time"
)

func TestCleanReference(t *testing.T) {
	for _, tc := range []struct {
		in, want string
		ok       bool
	}{
		{"  APP-91 ", "APP-91", true},
		{"", "", false},
		{"   ", "", false},
		{"a\x00b", "a\x00b", false},
		{strings.Repeat("r", 512), strings.Repeat("r", 512), true},
		{strings.Repeat("r", 513), strings.Repeat("r", 513), false},
	} {
		ref := tc.in
		if ok := CleanReference(&ref); ok != tc.ok || ref != tc.want {
			t.Errorf("CleanReference(%q) = %q, %v; want %q, %v", tc.in, ref, ok, tc.want, tc.ok)
		}
	}
}

func TestValidKey(t *testing.T) {
	for in, want := range map[string]bool{
		"booking-7":                         true,
		"":                                  false,
		" padded":                           false,
		"tab\tinside":                       false,
		strings.Repeat("k", MaxKeyLength):   true,
		strings.Repeat("k", MaxKeyLength+1): false,
	} {
		if got := ValidKey(in); got != want {
			t.Errorf("ValidKey(%q) = %v, want %v", in, got, want)
		}
	}
}

func TestParseInstant(t *testing.T) {
	got, err := ParseInstant("2026-03-13T09:30:00+02:00")
	if err != nil || !got.Equal(time.Date(2026, 3, 13, 7, 30, 0, 0, time.UTC)) || got.Location() != time.UTC {
		t.Fatalf("ParseInstant = %v, %v", got, err)
	}
	for _, in := range []string{"2026-03-13T09:30:00", "2026-03-13", "2026-03-13T09:30:00+24:00"} {
		if _, err := ParseInstant(in); err == nil {
			t.Errorf("ParseInstant(%q) accepted a time without a valid offset", in)
		}
	}
}

func TestNormalizeID(t *testing.T) {
	id := "00000000-0000-4000-8000-0000000000AB"
	if !NormalizeID(&id, true) || id != "00000000-0000-4000-8000-0000000000ab" {
		t.Fatalf("NormalizeID did not lower-case a valid ID: %q", id)
	}
	empty := ""
	if !NormalizeID(&empty, false) || NormalizeID(&empty, true) {
		t.Fatal("an empty ID must be valid only when optional")
	}
	bad := "not-a-uuid"
	if NormalizeID(&bad, false) {
		t.Fatal("NormalizeID accepted a value that is not a UUID")
	}
}

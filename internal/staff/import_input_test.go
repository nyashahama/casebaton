package staff

import (
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"strings"
	"testing"

	"github.com/nyashahama/casebaton/internal/staff/sources"
)

const validImportManifest = `{"schemaVersion":1,"kind":"full","facilityId":"F1","source":"theatre","epoch":"E1","sessionId":"S11","fileId":"S11-7","revision":7,"windowStart":"2027-01-11T08:00:00+02:00","windowEnd":"2027-01-11T12:00:00+02:00","extractedAt":"2027-01-07T09:00:00+02:00","rowCount":1,"sha256":"%s"}`

const validImportCSV = "bookingId,caseId,patientIssuer,patientId,roomId,surgeonId,startsAt,endsAt,procedure,side,state\n" +
	"B440,C731,H1,P4,R1,DR4,2027-01-11T08:00:00+02:00,2027-01-11T08:40:00+02:00,CATARACT,left,booked\n"

func TestImportManifestExactFieldsAndIntent(t *testing.T) {
	digest := sha256.Sum256([]byte(validImportCSV))
	raw := fmt.Sprintf(validImportManifest, hex.EncodeToString(digest[:]))
	manifest, err := sources.ParseImportManifest([]byte(raw))
	if err != nil {
		t.Fatal(err)
	}
	same, err := sources.ParseImportManifest([]byte(strings.Replace(raw, "2027-01-11T08:00:00+02:00", "2027-01-11T06:00:00Z", 1)))
	if err != nil || sources.ImportRequestDigest(manifest, digest) != sources.ImportRequestDigest(same, digest) {
		t.Fatal("the same instant should preserve the upload intent")
	}
	changed := sha256.Sum256([]byte(strings.ReplaceAll(validImportCSV, "\n", "\r\n")))
	if sources.ImportRequestDigest(manifest, digest) == sources.ImportRequestDigest(manifest, changed) {
		t.Fatal("different uploaded bytes should change the command intent")
	}

	for _, input := range []string{
		strings.Replace(raw, `"revision":7`, `"revision":7,"revision":8`, 1),
		strings.Replace(raw, `"revision":7`, `"Revision":7`, 1),
		strings.Replace(raw, `"rowCount":1`, `"rowCount":null`, 1),
		strings.Replace(raw, `"kind":"full"`, `"kind":"delta"`, 1),
		strings.Replace(raw, "+02:00", "", 1),
	} {
		if _, err := sources.ParseImportManifest([]byte(input)); err == nil {
			t.Errorf("accepted invalid manifest %s", input)
		}
	}
}

func TestImportCSVReportsSafeErrorAndRecord(t *testing.T) {
	digest := sha256.Sum256([]byte(validImportCSV))
	manifest, err := sources.ParseImportManifest([]byte(fmt.Sprintf(validImportManifest, hex.EncodeToString(digest[:]))))
	if err != nil {
		t.Fatal(err)
	}
	for _, test := range []struct {
		name, roster, Code, field string `json:"-"`
		record                    int
	}{
		{name: "valid", roster: validImportCSV},
		{name: "explicit deferral", roster: strings.Replace(validImportCSV, "booked", "deferred", 1)},
		{name: "completion needs the register", roster: strings.Replace(validImportCSV, "booked", "completed", 1), Code: "invalid_state", field: "state", record: 2},
		{name: "raw CRLF accepted", roster: strings.ReplaceAll(validImportCSV, "\n", "\r\n")},
		{name: "end equals start", roster: strings.Replace(validImportCSV, "08:40", "08:00", 1), Code: "invalid_interval", field: "endsAt", record: 2},
		{name: "exact header", roster: strings.Replace(validImportCSV, "bookingId", "BookingId", 1), Code: "invalid_header", record: 1},
		{name: "session limit", roster: strings.Replace(validImportCSV, "08:40", "12:01", 1), Code: "invalid_interval", field: "endsAt", record: 2},
		{name: "closed enum", roster: strings.Replace(validImportCSV, "left", "LEFT", 1), Code: "invalid_side", field: "side", record: 2},
		{name: "extra line", roster: validImportCSV + "\n", Code: "invalid_csv", record: 3},
		{name: "ambiguous booking", roster: validImportCSV + strings.Split(validImportCSV, "\n")[1], Code: "duplicate_booking", field: "bookingId", record: 3},
	} {
		t.Run(test.name, func(t *testing.T) {
			rows, issue := sources.ParseImportRows([]byte(test.roster), manifest)
			if test.Code == "" {
				if issue != nil || len(rows) != 1 || rows[0].Booking != "B440" {
					t.Fatalf("valid row not returned: %+v %+v", rows, issue)
				}
				return
			}
			if issue == nil || issue.Code != test.Code || issue.Field != test.field || issue.Record != test.record || rows != nil {
				t.Fatalf("unexpected rejection: %+v, rows %+v", issue, rows)
			}
		})
	}
}

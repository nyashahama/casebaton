package staff

import (
	"bytes"
	"crypto/sha256"
	"encoding/csv"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"mime"
	"net/http"
	"regexp"
	"slices"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"
)

const (
	maxImportManifest = 8 << 10
	maxImportCSV      = 2 << 20
	maxImportRows     = 1000
)

// maxImportKey is the longest key or hospital reference a command accepts.
const maxImportKey = 128

type importTime struct{ time.Time }

var importTimePattern = regexp.MustCompile(`^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(\.[0-9]{1,6})?(Z|[+-]([01][0-9]|2[0-3]):[0-5][0-9])$`)

func parseImportTime(value string) (time.Time, error) {
	if !importTimePattern.MatchString(value) {
		return time.Time{}, errors.New("time must carry an offset")
	}
	instant, err := time.Parse(time.RFC3339, value)
	instant = instant.UTC()
	if err != nil || instant.Year() < 1 || instant.Year() > 9999 {
		return time.Time{}, errors.New("invalid time")
	}
	return instant, nil
}

func (t *importTime) UnmarshalJSON(raw []byte) error {
	var value string
	if err := json.Unmarshal(raw, &value); err != nil {
		return err
	}
	instant, err := parseImportTime(value)
	t.Time = instant
	return err
}

type importManifest struct {
	SchemaVersion int        `json:"schemaVersion"`
	Kind          string     `json:"kind"`
	Facility      string     `json:"facilityId"`
	Source        string     `json:"source"`
	Epoch         string     `json:"epoch"`
	Session       string     `json:"sessionId"`
	File          string     `json:"fileId"`
	Revision      int64      `json:"revision"`
	WindowStart   importTime `json:"windowStart"`
	WindowEnd     importTime `json:"windowEnd"`
	ExtractedAt   importTime `json:"extractedAt"`
	RowCount      int        `json:"rowCount"`
	SHA256        string     `json:"sha256"`
}

var importManifestFields = []string{
	"schemaVersion", "kind", "facilityId", "source", "epoch", "sessionId", "fileId",
	"revision", "windowStart", "windowEnd", "extractedAt", "rowCount", "sha256",
}

func importKey(value string) bool {
	return value != "" && len(value) <= maxImportKey && strings.TrimSpace(value) == value &&
		strings.IndexFunc(value, unicode.IsControl) == -1
}

// Read exact field names so a repeated or wrongly cased field cannot change the intent.
func parseImportManifest(raw []byte) (importManifest, error) {
	var manifest importManifest
	invalid := errors.New("invalid v1 full-session manifest")
	if !utf8.Valid(raw) {
		return manifest, invalid
	}
	reader := json.NewDecoder(bytes.NewReader(raw))
	if token, err := reader.Token(); err != nil || token != json.Delim('{') {
		return manifest, invalid
	}
	seen := make(map[string]bool, len(importManifestFields))
	for reader.More() {
		key, err := reader.Token()
		field, isString := key.(string)
		if err != nil || !isString || seen[field] || !slices.Contains(importManifestFields, field) {
			return manifest, invalid
		}
		var value json.RawMessage
		if err := reader.Decode(&value); err != nil || bytes.Equal(value, []byte("null")) {
			return manifest, invalid
		}
		seen[field] = true
	}
	if len(seen) != len(importManifestFields) || json.Unmarshal(raw, &manifest) != nil {
		return manifest, invalid
	}
	for _, value := range []string{manifest.Facility, manifest.Source, manifest.Epoch, manifest.Session, manifest.File} {
		if !importKey(value) {
			return manifest, invalid
		}
	}
	digest, err := hex.DecodeString(manifest.SHA256)
	if err != nil || len(digest) != sha256.Size || manifest.SchemaVersion != 1 || manifest.Kind != "full" ||
		manifest.Revision < 1 || manifest.RowCount < 0 || manifest.RowCount > maxImportRows ||
		!manifest.WindowStart.Before(manifest.WindowEnd.Time) {
		return manifest, invalid
	}
	manifest.SHA256 = hex.EncodeToString(digest)
	return manifest, nil
}

func importRequestDigest(manifest importManifest, fileDigest [sha256.Size]byte) [sha256.Size]byte {
	normalized, _ := json.Marshal(manifest) // All fields are checked scalar values.
	return sha256.Sum256(append(normalized, fileDigest[:]...))
}

var errImportTooLarge = errors.New("import exceeds size limit")

// Read exactly two parts and keep the roster bytes as uploaded.
func readImportBody(r *http.Request) (importManifest, []byte, error) {
	var manifest importManifest
	mediaType, _, err := mime.ParseMediaType(r.Header.Get("Content-Type"))
	if err != nil || mediaType != "multipart/form-data" {
		return manifest, nil, errors.New("expected multipart form data")
	}
	r.Body = http.MaxBytesReader(nil, r.Body, maxImportManifest+maxImportCSV+(32<<10))
	reader, err := r.MultipartReader()
	if err != nil {
		return manifest, nil, err
	}
	var roster, manifestBytes []byte
	for {
		part, err := reader.NextRawPart()
		if errors.Is(err, io.EOF) {
			break
		}
		if err != nil {
			return manifest, nil, err
		}
		var target *[]byte
		var limit int
		switch part.FormName() {
		case "manifest":
			target, limit = &manifestBytes, maxImportManifest
		case "roster":
			target, limit = &roster, maxImportCSV
		default:
			return manifest, nil, errors.New("unexpected multipart field")
		}
		if *target != nil || part.Header.Get("Content-Transfer-Encoding") != "" {
			return manifest, nil, errors.New("invalid multipart field")
		}
		*target, err = io.ReadAll(io.LimitReader(part, int64(limit)+1))
		if err != nil {
			return manifest, nil, err
		}
		if len(*target) > limit {
			return manifest, nil, errImportTooLarge
		}
	}
	if manifestBytes == nil || roster == nil {
		return manifest, nil, errors.New("missing multipart field")
	}
	manifest, err = parseImportManifest(manifestBytes)
	return manifest, roster, err
}

type importProblem struct {
	Code   string `json:"code"`
	Record int    `json:"record,omitempty"`
	Field  string `json:"field,omitempty"`

	candidate *importRow
	bookingID string
}

type importRow struct {
	Record                 int
	Booking, Case          string
	Issuer, Person         string
	Room, Surgeon          string
	Start, End             time.Time
	Procedure, Side, State string
}

var importCSVHeader = []string{
	"bookingId", "caseId", "patientIssuer", "patientId", "roomId", "surgeonId",
	"startsAt", "endsAt", "procedure", "side", "state",
}

// Check the full UTF-8 file before any booking rows are written.
func parseImportRows(raw []byte, manifest importManifest) ([]importRow, *importProblem) {
	if !utf8.Valid(raw) {
		return nil, &importProblem{Code: "invalid_encoding"}
	}
	reader := csv.NewReader(bytes.NewReader(raw))
	reader.FieldsPerRecord = len(importCSVHeader)
	header, err := reader.Read()
	if err != nil || !slices.Equal(header, importCSVHeader) || startsWithEmptyImportLine(raw) {
		return nil, &importProblem{Code: "invalid_header", Record: 1}
	}
	rows := make([]importRow, 0, manifest.RowCount)
	seen := make(map[string]bool, manifest.RowCount)
	for record := 2; ; record++ {
		if startsWithEmptyImportLine(raw[reader.InputOffset():]) {
			return nil, &importProblem{Code: "invalid_csv", Record: record}
		}
		fields, err := reader.Read()
		if errors.Is(err, io.EOF) {
			break
		}
		if err != nil {
			return nil, &importProblem{Code: "invalid_csv", Record: record}
		}
		if record > maxImportRows+1 {
			return nil, &importProblem{Code: "row_count_mismatch"}
		}
		for i, field := range fields {
			if !importKey(field) {
				return nil, &importProblem{Code: "invalid_field", Record: record, Field: importCSVHeader[i]}
			}
		}
		if seen[fields[0]] {
			return nil, &importProblem{Code: "duplicate_booking", Record: record, Field: "bookingId"}
		}
		seen[fields[0]] = true
		row := importRow{
			Record: record, Booking: fields[0], Case: fields[1], Issuer: fields[2], Person: fields[3],
			Room: fields[4], Surgeon: fields[5], Procedure: fields[8], Side: fields[9], State: fields[10],
		}
		start, err := parseImportTime(fields[6])
		if err != nil || start.Before(manifest.WindowStart.Time) || !start.Before(manifest.WindowEnd.Time) {
			return nil, &importProblem{Code: "invalid_interval", Record: record, Field: "startsAt", candidate: &row}
		}
		end, err := parseImportTime(fields[7])
		if err != nil || !start.Before(end) || end.After(manifest.WindowEnd.Time) {
			return nil, &importProblem{Code: "invalid_interval", Record: record, Field: "endsAt", candidate: &row}
		}
		if fields[9] != "left" && fields[9] != "right" {
			return nil, &importProblem{Code: "invalid_side", Record: record, Field: "side", candidate: &row}
		}
		switch fields[10] {
		case "booked", "cancelled", "deferred":
		default:
			return nil, &importProblem{Code: "invalid_state", Record: record, Field: "state", candidate: &row}
		}
		row.Start, row.End = start, end
		rows = append(rows, row)
	}
	if len(rows) != manifest.RowCount {
		return nil, &importProblem{Code: "row_count_mismatch"}
	}
	return rows, nil
}

func startsWithEmptyImportLine(raw []byte) bool {
	return bytes.HasPrefix(raw, []byte("\n")) || bytes.HasPrefix(raw, []byte("\r\n"))
}

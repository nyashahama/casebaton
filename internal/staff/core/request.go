package core

import (
	"bytes"
	"encoding/json"
	"io"
	"mime"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"unicode/utf8"
)

// Request helpers shared by every handler: path IDs, idempotency keys, versions and JSON bodies.

// UUIDPattern accepts a canonical UUID in a path or query value before it reaches SQL.
var UUIDPattern = regexp.MustCompile(`^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$`)

// IdempotencyKey reads the one Idempotency-Key that names a command intent.
func IdempotencyKey(r *http.Request) (string, error) {
	key := r.Header.Get("Idempotency-Key")
	if strings.TrimSpace(key) == "" || len(key) > 200 || !utf8.ValidString(key) || len(r.Header.Values("Idempotency-Key")) != 1 ||
		strings.IndexFunc(key, func(r rune) bool { return r < 0x20 || r == 0x7f }) >= 0 {
		return "", Problem(400, "invalid_idempotency_key")
	}
	return key, nil
}

// ExpectedVersion reads a quoted record version from If-Match, as returned in the record's ETag.
func ExpectedVersion(r *http.Request) (int64, error) {
	header := r.Header.Get("If-Match")
	if header == "" {
		return 0, Problem(428, "version_required")
	}
	if len(r.Header.Values("If-Match")) != 1 || len(header) < 3 || header[0] != '"' || header[len(header)-1] != '"' {
		return 0, Problem(400, "invalid_version")
	}
	n, err := strconv.ParseInt(header[1:len(header)-1], 10, 64)
	if err != nil || n < 1 || strconv.Quote(strconv.FormatInt(n, 10)) != header {
		return 0, Problem(400, "invalid_version")
	}
	return n, nil
}

// ReadCommandBody decodes one JSON object of at most 16 KiB and rejects unknown fields.
func ReadCommandBody(r *http.Request, into any) error {
	kind, _, err := mime.ParseMediaType(r.Header.Get("Content-Type"))
	if err != nil || kind != "application/json" {
		return Problem(http.StatusUnsupportedMediaType, "json_required")
	}
	const limit = 16 << 10
	data, err := io.ReadAll(io.LimitReader(r.Body, limit+1))
	if err != nil || len(data) > limit {
		return Problem(http.StatusBadRequest, "invalid_body")
	}
	decoder := json.NewDecoder(bytes.NewReader(data))
	decoder.DisallowUnknownFields()
	if decoder.Decode(into) != nil || decoder.Decode(new(any)) != io.EOF {
		return Problem(http.StatusBadRequest, "invalid_body")
	}
	return nil
}

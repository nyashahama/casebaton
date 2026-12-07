package core

import (
	"crypto/sha256"
	"encoding/json"
	"errors"
	"regexp"
	"strings"
	"time"
	"unicode"

	"github.com/jackc/pgx/v5/pgconn"
)

// NormalizeID lower-cases an ID in place and reports whether it is a UUID. An empty optional
// ID is valid.
func NormalizeID(value *string, required bool) bool {
	*value = strings.ToLower(*value)
	return (!required && *value == "") || UUIDPattern.MatchString(*value)
}

// DisplayNameSQL is the SQL for a staff row's name, falling back to the sign-in subject.
func DisplayNameSQL(alias string) string {
	return `coalesce((SELECT display_name FROM staff_profile p WHERE (p.facility_id,p.staff_id)=(` +
		alias + `.facility_id,` + alias + `.id)),` + alias + `.subject)`
}

// IsSQLState reports whether err is a PostgreSQL error with the given SQLSTATE code.
func IsSQLState(err error, state string) bool {
	var pgErr *pgconn.PgError
	return errors.As(err, &pgErr) && pgErr.Code == state
}

// MaxKeyLength is the longest key or hospital reference a command accepts.
const MaxKeyLength = 128

// Instant is a JSON time that must carry its UTC offset, such as 2026-03-13T09:30:00+02:00.
type Instant struct{ time.Time }

var instantPattern = regexp.MustCompile(`^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(\.[0-9]{1,6})?(Z|[+-]([01][0-9]|2[0-3]):[0-5][0-9])$`)

// ParseInstant parses a time with an explicit offset and returns it in UTC.
func ParseInstant(value string) (time.Time, error) {
	if !instantPattern.MatchString(value) {
		return time.Time{}, errors.New("time must carry an offset")
	}
	instant, err := time.Parse(time.RFC3339, value)
	instant = instant.UTC()
	if err != nil || instant.Year() < 1 || instant.Year() > 9999 {
		return time.Time{}, errors.New("invalid time")
	}
	return instant, nil
}

func (t *Instant) UnmarshalJSON(raw []byte) error {
	var value string
	if err := json.Unmarshal(raw, &value); err != nil {
		return err
	}
	instant, err := ParseInstant(value)
	t.Time = instant
	return err
}

// ValidKey reports whether a client key or hospital reference is non-empty, at most
// MaxKeyLength bytes, free of control characters and without surrounding space.
func ValidKey(value string) bool {
	return value != "" && len(value) <= MaxKeyLength && strings.TrimSpace(value) == value &&
		strings.IndexFunc(value, unicode.IsControl) == -1
}

// ValidReference reports whether a free-text evidence reference is non-empty, at most 512 bytes
// and free of NUL bytes, which PostgreSQL text cannot store.
func ValidReference(ref string) bool {
	return ref != "" && len(ref) <= 512 && !strings.ContainsRune(ref, 0)
}

// Digest returns the SHA-256 of text. PostgreSQL stores digests of session tokens and keys;
// the original session token lives only in an HTTP-only cookie.
func Digest(text string) []byte { sum := sha256.Sum256([]byte(text)); return sum[:] }

// CleanReference trims surrounding space from a free-text reference in place and reports
// whether the result is a valid reference.
func CleanReference(ref *string) bool {
	*ref = strings.TrimSpace(*ref)
	return ValidReference(*ref)
}

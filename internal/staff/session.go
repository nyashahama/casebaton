package staff

import (
	"context"
	"crypto/rand"
	"crypto/subtle"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"mime"
	"net/http"
	"time"

	"github.com/nyashahama/casebaton/internal/staff/cases"
	"github.com/nyashahama/casebaton/internal/staff/core"
	"github.com/nyashahama/casebaton/internal/staff/offers"
)

const cookieName = "casebaton_staff"
const localIssuer = "urn:fixture"

func csrfToken(token string) string { return hex.EncodeToString(core.Digest("staff form " + token)) }

func (s *server) login(w http.ResponseWriter, r *http.Request) {
	kind, _, _ := mime.ParseMediaType(r.Header.Get("Content-Type"))
	if kind != "application/json" {
		sendError(w, core.Problem(415, "json_required"), r.Pattern)
		return
	}
	var input struct{ Username, Password string }
	dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, 4096))
	if dec.Decode(&input) != nil || dec.Decode(new(any)) != io.EOF {
		sendError(w, core.Problem(400, "invalid_login"), r.Pattern)
		return
	}
	expected, ok := s.site.Accounts[input.Username]
	if !ok || expected == "" || subtle.ConstantTimeCompare(core.Digest(input.Password), core.Digest(expected)) != 1 {
		sendError(w, core.Problem(401, "invalid_login"), r.Pattern)
		return
	}
	if err := s.startSession(w, r, localIssuer, input.Username, time.Now().Add(8*time.Hour)); err != nil {
		sendError(w, err, r.Pattern)
		return
	}
	writeReply(w, core.Reply{Body: map[string]string{"subject": input.Username}})
}

func (s *server) sessionCookie() *http.Cookie {
	c := &http.Cookie{Name: cookieName, Path: "/v1/", HttpOnly: true, SameSite: http.SameSiteStrictMode}
	if s.site.Login != nil {
		c.Name = "__Host-casebaton_staff"
		c.Path = "/"
		c.Secure = true
		c.SameSite = http.SameSiteLaxMode
	}
	return c
}

func (s *server) startSession(w http.ResponseWriter, r *http.Request, issuer, subject string, expires time.Time) error {
	ctx := r.Context()
	generation, err := offers.StaffGeneration(ctx, s.site.BookingJournal)
	if err != nil {
		return err
	}
	now := time.Now()
	if maxExpiry := now.Add(8 * time.Hour); expires.After(maxExpiry) {
		expires = maxExpiry
	}
	lifetime := int(expires.Sub(now).Seconds())
	if lifetime < 1 {
		return core.Problem(401, "invalid_login")
	}
	tx, err := core.BeginFacility(ctx, s.db, s.site.FacilityID)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	token := rand.Text()
	var staffID string
	err = tx.QueryRowContext(ctx, `INSERT INTO staff_session(facility_id,staff_id,token_digest,csrf_digest,recovery_generation,expires_at)
        SELECT facility_id,id,$4,$5,$6,$7 FROM staff
        WHERE facility_id=$1 AND issuer=$2 AND subject=$3 AND principal_kind='staff' AND inactive_at IS NULL
        RETURNING staff_id`, s.site.FacilityID, issuer, subject, core.Digest(token), core.Digest(csrfToken(token)), generation, expires).Scan(&staffID)
	if errors.Is(err, sql.ErrNoRows) {
		return core.Problem(401, "invalid_login")
	}
	if err != nil {
		return err
	}
	if err := tx.Commit(); err != nil {
		return err
	}
	c := s.sessionCookie()
	c.Value, c.MaxAge = token, lifetime
	http.SetCookie(w, c)
	return nil
}

func (s *server) actor(ctx context.Context, tx *sql.Tx, token string, r *http.Request) (core.Actor, error) {
	a := core.Actor{FacilityID: s.site.FacilityID, FacilityCode: s.site.FacilityCode}
	generation, err := offers.StaffGeneration(ctx, s.site.BookingJournal)
	if err != nil {
		return a, err
	}
	issuer := localIssuer
	if s.site.Login != nil {
		issuer = s.site.Login.issuer
	}
	var csrf []byte
	// A concurrent sign-out must finish before this request or wait for its commit.
	err = tx.QueryRowContext(ctx, `SELECT u.id,u.subject,k.csrf_digest,k.recovery_generation FROM staff_session k JOIN staff u ON (u.facility_id,u.id)=(k.facility_id,k.staff_id)
        WHERE k.facility_id=$1 AND k.token_digest=$2 AND k.revoked_at IS NULL AND k.expires_at>clock_timestamp()
          AND k.recovery_generation=$3 AND u.issuer=$4 AND u.principal_kind='staff' AND u.inactive_at IS NULL FOR SHARE OF k`, a.FacilityID, core.Digest(token), generation, issuer).Scan(&a.StaffID, &a.Subject, &csrf, &a.RecoveryGeneration)
	if errors.Is(err, sql.ErrNoRows) {
		return a, core.Problem(401, "sign_in_required")
	}
	if err != nil {
		return a, err
	}
	if r.Method != "GET" && r.Method != "HEAD" && subtle.ConstantTimeCompare(core.Digest(r.Header.Get("X-CSRF-Token")), csrf) != 1 {
		return a, core.Problem(403, "csrf_required")
	}
	// A new journal generation is closed to effects until the current database has passed readback.
	err = tx.QueryRowContext(ctx, `
		SELECT EXISTS (SELECT FROM recovery_gate WHERE facility_id=$1 AND generation>$2)
		    OR ($2>1 AND NOT EXISTS (
			SELECT FROM recovery_gate WHERE (facility_id,generation)=($1,$2) AND released_at IS NOT NULL
		))
	`, a.FacilityID, generation).Scan(&a.EffectsFenced)
	if err != nil {
		return a, err
	}
	return a, nil
}

func (s *server) session(r *http.Request, tx *sql.Tx, a core.Actor) (core.Reply, error) {
	canImport, err := core.Allowed(r.Context(), tx, a, "import_list", "any", nil)
	if err != nil {
		return core.Reply{}, err
	}
	canVerify, err := core.Allowed(r.Context(), tx, a, "verify_funding", "any", nil)
	if err != nil {
		return core.Reply{}, err
	}
	var zone string
	if err := tx.QueryRowContext(r.Context(), "SELECT timezone FROM facility WHERE id=$1", a.FacilityID).Scan(&zone); err != nil {
		return core.Reply{}, err
	}
	cookie, _ := r.Cookie(s.sessionCookie().Name)
	result := map[string]any{"subject": a.Subject, "timeZone": zone, "facilityId": a.FacilityCode, "csrfToken": csrfToken(cookie.Value),
		"sessionId": s.site.SessionRef, "canImport": canImport, "canVerify": canVerify}
	var grants json.RawMessage
	if err := tx.QueryRowContext(r.Context(), `
		SELECT coalesce(jsonb_agg(DISTINCT jsonb_build_object('role',role_code,'capability',capability)), '[]')
		FROM staff_grant WHERE (facility_id,staff_id)=($1,$2) AND revoked_at IS NULL
		AND valid_from<=statement_timestamp() AND (valid_until IS NULL OR valid_until>statement_timestamp())
	`, a.FacilityID, a.StaffID).Scan(&grants); err != nil {
		return core.Reply{}, err
	}
	result["staffId"], result["grants"] = a.StaffID, grants
	// The profile name is for display. Sign-in still matches issuer and subject.
	var name sql.NullString
	if err := tx.QueryRowContext(r.Context(), "SELECT display_name FROM staff_profile WHERE (facility_id,staff_id)=($1,$2)",
		a.FacilityID, a.StaffID).Scan(&name); err != nil && !errors.Is(err, sql.ErrNoRows) {
		return core.Reply{}, err
	}
	result["name"] = name.String
	if s.site.Login != nil {
		result["signInUrl"] = facilitySignInPath
		session, err := cases.DefaultWorklistSession(r.Context(), tx, a, "")
		if err != nil {
			return core.Reply{}, err
		}
		result["sessionRef"], result["sessionUuid"], result["sessionId"] = session.Ref, session.ID, session.Ref
		if session.Ambiguous {
			result["sessionId"] = session.ID
		}
	}
	return core.Reply{Body: result}, nil
}

func (s *server) logout(r *http.Request, tx *sql.Tx, a core.Actor) (core.Reply, error) {
	cookie, _ := r.Cookie(s.sessionCookie().Name)
	_, err := tx.ExecContext(r.Context(), "UPDATE staff_session SET revoked_at=clock_timestamp() WHERE facility_id=$1 AND token_digest=$2", a.FacilityID, core.Digest(cookie.Value))
	expired := s.sessionCookie()
	expired.MaxAge = -1
	return core.Reply{Status: 204, Header: http.Header{"Set-Cookie": {expired.String()}}}, err
}

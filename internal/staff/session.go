package staff

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"mime"
	"net/http"
)

const cookieName = "casebaton_staff"
const localIssuer = "urn:fixture"

// PostgreSQL stores digests. The original session token lives in an HTTP-only cookie.
func digest(text string) []byte     { sum := sha256.Sum256([]byte(text)); return sum[:] }
func csrfToken(token string) string { return hex.EncodeToString(digest("staff form " + token)) }

func (s *server) login(w http.ResponseWriter, r *http.Request) {
	kind, _, _ := mime.ParseMediaType(r.Header.Get("Content-Type"))
	if kind != "application/json" {
		sendError(w, problem(415, "json_required"), r.Pattern)
		return
	}
	var input struct{ Username, Password string }
	dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, 4096))
	if dec.Decode(&input) != nil || dec.Decode(new(any)) != io.EOF {
		sendError(w, problem(400, "invalid_login"), r.Pattern)
		return
	}
	expected, ok := s.site.Accounts[input.Username]
	if !ok || expected == "" || subtle.ConstantTimeCompare(digest(input.Password), digest(expected)) != 1 {
		sendError(w, problem(401, "invalid_login"), r.Pattern)
		return
	}
	ctx := r.Context()
	generation, err := s.staffGeneration(ctx)
	if err != nil {
		sendError(w, err, r.Pattern)
		return
	}
	tx, err := beginFacility(ctx, s.db, s.site.FacilityID)
	if err != nil {
		sendError(w, err, r.Pattern)
		return
	}
	defer tx.Rollback()
	token := rand.Text()
	// Create the session only for a live staff identity at the configured site.
	var staffID string
	err = tx.QueryRowContext(ctx, `INSERT INTO staff_session(facility_id,staff_id,token_digest,csrf_digest,recovery_generation,expires_at)
        SELECT facility_id,id,$4,$5,$6,now()+interval '8 hours' FROM staff
        WHERE facility_id=$1 AND issuer=$2 AND subject=$3 AND principal_kind='staff' AND inactive_at IS NULL
        RETURNING staff_id`, s.site.FacilityID, localIssuer, input.Username, digest(token), digest(csrfToken(token)), generation).Scan(&staffID)
	if errors.Is(err, sql.ErrNoRows) {
		err = problem(401, "invalid_login")
	}
	if err == nil {
		err = tx.Commit()
	}
	if err != nil {
		sendError(w, err, r.Pattern)
		return
	}
	http.SetCookie(w, &http.Cookie{Name: cookieName, Value: token, Path: "/v1/", HttpOnly: true, SameSite: http.SameSiteStrictMode, MaxAge: 8 * 3600})
	writeReply(w, Reply{Status: 200, Body: map[string]string{"subject": input.Username}})
}

func (s *server) actor(ctx context.Context, tx *sql.Tx, token string, r *http.Request) (Actor, error) {
	a := Actor{FacilityID: s.site.FacilityID, FacilityCode: s.site.FacilityCode}
	generation, err := s.staffGeneration(ctx)
	if err != nil {
		return a, err
	}
	var csrf []byte
	// A concurrent sign-out must finish before this request or wait for its commit.
	err = tx.QueryRowContext(ctx, `SELECT u.id,u.subject,k.csrf_digest,k.recovery_generation FROM staff_session k JOIN staff u ON (u.facility_id,u.id)=(k.facility_id,k.staff_id)
        WHERE k.facility_id=$1 AND k.token_digest=$2 AND k.revoked_at IS NULL AND k.expires_at>clock_timestamp()
          AND k.recovery_generation=$3 AND u.inactive_at IS NULL FOR SHARE OF k`, a.FacilityID, digest(token), generation).Scan(&a.StaffID, &a.Subject, &csrf, &a.RecoveryGeneration)
	if errors.Is(err, sql.ErrNoRows) {
		return a, problem(401, "sign_in_required")
	}
	if err != nil {
		return a, err
	}
	if r.Method != "GET" && r.Method != "HEAD" && subtle.ConstantTimeCompare(digest(r.Header.Get("X-CSRF-Token")), csrf) != 1 {
		return a, problem(403, "csrf_required")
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

func (s *server) session(r *http.Request, tx *sql.Tx, a Actor) (Reply, error) {
	canImport, err := allowed(r.Context(), tx, a, "import_list", "any", nil)
	if err != nil {
		return Reply{}, err
	}
	canVerify, err := allowed(r.Context(), tx, a, "verify_funding", "any", nil)
	if err != nil {
		return Reply{}, err
	}
	var zone string
	if err := tx.QueryRowContext(r.Context(), "SELECT timezone FROM facility WHERE id=$1", a.FacilityID).Scan(&zone); err != nil {
		return Reply{}, err
	}
	cookie, _ := r.Cookie(cookieName)
	return Reply{Body: map[string]any{"subject": a.Subject, "timeZone": zone, "facilityId": a.FacilityCode, "csrfToken": csrfToken(cookie.Value), "sessionId": s.site.SessionRef, "canImport": canImport, "canVerify": canVerify}}, nil
}

func (s *server) logout(r *http.Request, tx *sql.Tx, a Actor) (Reply, error) {
	cookie, _ := r.Cookie(cookieName)
	_, err := tx.ExecContext(r.Context(), "UPDATE staff_session SET revoked_at=clock_timestamp() WHERE facility_id=$1 AND token_digest=$2", a.FacilityID, digest(cookie.Value))
	expired := http.Cookie{Name: cookieName, Path: "/v1/", MaxAge: -1, HttpOnly: true, SameSite: http.SameSiteStrictMode}
	return Reply{Status: 204, Header: http.Header{"Set-Cookie": {expired.String()}}}, err
}

package staff

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"io/fs"
	"log"
	"net"
	"net/http"
	"path"
	"strings"
	"time"

	"github.com/jackc/pgx/v5/pgconn"

	"github.com/nyashahama/casebaton/internal/staff/core"
	"github.com/nyashahama/casebaton/internal/staff/offers"
)

// Site binds a server to a single facility. Rehearsals use Accounts and facilities use Login.
type Site struct {
	FacilityID, FacilityCode, SessionRef string
	Accounts                             map[string]string
	BookingJournal                       offers.BookingEffectJournal
	Login                                *FacilityLogin
}

type server struct {
	db        *sql.DB
	site      Site
	mux       *http.ServeMux
	protected http.Handler
}

// newServer installs sign-in and the staff files before the workflow routes are added.
func newServer(db *sql.DB, site Site, assets fs.FS) *server {
	s := &server{db: db, site: site, mux: http.NewServeMux()}
	if site.Login == nil {
		s.mux.HandleFunc("POST /v1/login", s.login)
		s.mux.HandleFunc("/auth/", http.NotFound)
	} else {
		s.mux.HandleFunc("GET "+facilitySignInPath, s.startFacilityLogin)
		s.mux.HandleFunc("GET /auth/callback", s.finishFacilityLogin)
		s.mux.HandleFunc("/auth/", http.NotFound)
	}
	s.mux.HandleFunc("GET /v1/session", s.withStaff("", s.session))
	s.mux.HandleFunc("POST /v1/logout", s.withStaff("", s.logout))
	s.mux.HandleFunc("/v1/", func(w http.ResponseWriter, r *http.Request) { sendError(w, core.Problem(404, "not_found"), r.Pattern) })
	s.mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet && r.Method != http.MethodHead {
			w.Header().Set("Allow", "GET, HEAD")
			http.Error(w, "Method not allowed.", http.StatusMethodNotAllowed)
			return
		}
		filename := strings.TrimPrefix(r.URL.Path, "/")
		if strings.HasPrefix(filename, "assets/") || strings.HasPrefix(filename, "workspace/assets/") || path.Ext(filename) != "" {
			http.FileServerFS(assets).ServeHTTP(w, r)
			return
		}
		if site.Login != nil && !s.facilityPageAllowed(w, r) {
			return
		}
		// A bookmarked case still starts with the same staff page.
		entry := "index.html"
		if filename != "staff" && !strings.HasPrefix(filename, "staff/") {
			if _, err := fs.Stat(assets, "workspace/index.html"); err == nil {
				entry = "workspace/index.html"
			}
		}
		index, err := fs.ReadFile(assets, entry)
		if err != nil {
			http.Error(w, "Staff build is missing.", 503)
			return
		}
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		if r.Method != "HEAD" {
			_, _ = w.Write(index)
		}
	})
	s.protected = http.NewCrossOriginProtection().Handler(s.mux)
	return s
}

func (s *server) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Referrer-Policy", "no-referrer")
	w.Header().Set("Content-Security-Policy", "default-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'")
	if s.site.Login != nil {
		if !strings.EqualFold(r.Host, s.site.Login.host) {
			sendError(w, core.Problem(403, "facility_host_required"), "")
			return
		}
		w.Header().Set("Strict-Transport-Security", "max-age=31536000")
	} else {
		host := r.Host
		if h, _, err := net.SplitHostPort(host); err == nil {
			host = h
		}
		if ip := net.ParseIP(strings.Trim(host, "[]")); host != "localhost" && (ip == nil || !ip.IsLoopback()) {
			sendError(w, core.Problem(403, "local_host_required"), "")
			return
		}
	}
	s.protected.ServeHTTP(w, r)
}

func writeReply(w http.ResponseWriter, reply core.Reply) {
	for key, values := range reply.Header {
		for _, v := range values {
			w.Header().Add(key, v)
		}
	}
	if reply.Status == 0 {
		reply.Status = http.StatusOK
	}
	if reply.Body != nil {
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
	}
	w.WriteHeader(reply.Status)
	if reply.Body != nil {
		_ = json.NewEncoder(w).Encode(reply.Body)
	}
}

func sendError(w http.ResponseWriter, err error, route string) {
	var e core.RequestError
	if !errors.As(err, &e) {
		// SQLSTATE helps locate a failed query without logging its values or a patient ID.
		var pg *pgconn.PgError
		if errors.As(err, &pg) {
			log.Printf("staff request %s failed with SQLSTATE %s", route, pg.Code)
		} else if !errors.Is(err, context.Canceled) {
			log.Printf("staff request %s failed (%T)", route, err)
		}
		e = core.RequestError{Status: http.StatusInternalServerError, Code: "request_failed"}
	}
	writeReply(w, core.Reply{Status: e.Status, Body: map[string]string{"code": e.Code}})
}

// A client that loses a facility session can start a fresh top-level sign-in.
func (s *server) sendStaffError(w http.ResponseWriter, err error, route string) {
	var e core.RequestError
	if s.site.Login != nil && errors.As(err, &e) && e.Status == http.StatusUnauthorized && e.Code == "sign_in_required" {
		writeReply(w, core.Reply{Status: e.Status, Body: map[string]string{"code": e.Code, "signInUrl": facilitySignInPath}})
		return
	}
	sendError(w, err, route)
}

// withStaff checks the signed-in identity, runs the command and commits before replying.
func (s *server) withStaff(kind string, next core.Endpoint) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		cookie, err := r.Cookie(s.sessionCookie().Name)
		if err != nil || len(cookie.Value) < 20 || len(cookie.Value) > 100 {
			s.sendStaffError(w, core.Problem(401, "sign_in_required"), r.Pattern)
			return
		}
		if r.Method == "POST" {
			r.Body = http.MaxBytesReader(w, r.Body, 10<<20)
		}
		ctx, cancel := context.WithTimeout(r.Context(), 30*time.Second)
		defer cancel()
		r = r.WithContext(ctx)
		tx, err := core.BeginFacility(ctx, s.db, s.site.FacilityID)
		if err != nil {
			sendError(w, err, r.Pattern)
			return
		}
		defer tx.Rollback()
		actor, err := s.actor(ctx, tx, cookie.Value, r)
		if err == nil && kind != "" && r.PathValue("facility") != actor.FacilityCode {
			err = core.Problem(http.StatusNotFound, "not_found")
		}
		var reply core.Reply
		if err == nil {
			reply, err = next(r, tx, actor)
		}
		if err != nil {
			_ = tx.Rollback()
			var denied core.RequestError
			if actor.StaffID != "" && kind != "" && errors.As(err, &denied) &&
				(denied.Status == http.StatusForbidden || denied.Status == http.StatusNotFound) {
				if auditErr := s.auditDenied(r, actor, kind, denied.Status); auditErr != nil {
					err = auditErr
				}
			}
			s.sendStaffError(w, err, r.Pattern)
			return
		}
		if err := tx.Commit(); err != nil {
			sendError(w, err, r.Pattern)
			return
		}
		writeReply(w, reply)
	}
}

// The request has rolled back. Save its access decision in a separate transaction.
func (s *server) auditDenied(r *http.Request, a core.Actor, kind string, status int) error {
	outcome := "denied"
	if status == http.StatusNotFound {
		// A masked 404 covers both a missing record and one outside this person's scope.
		outcome = "unavailable"
	}
	tx, err := core.BeginFacility(r.Context(), s.db, a.FacilityID)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if err := core.AuditAccess(r, tx, a, kind, outcome); err != nil {
		return err
	}
	return tx.Commit()
}

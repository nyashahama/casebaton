package staff

import (
	"context"
	"crypto/rand"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"time"

	"github.com/jackc/pgx/v5/pgconn"
	"github.com/nyashahama/casebaton/internal/staff/core"
)

// The response writer records only server-owned metadata. A URL or an error string
// can contain a patient reference, a sign-in code or a mail address.
type requestLog struct {
	http.ResponseWriter
	clientContext      context.Context
	clientDisconnected bool
	status             int
	staffID            string
	code               string
	sqlState           string
	errorType          string
}

func (w *requestLog) Unwrap() http.ResponseWriter { return w.ResponseWriter }

func (w *requestLog) WriteHeader(status int) {
	if w.status != 0 {
		return
	}
	w.status = status
	w.ResponseWriter.WriteHeader(status)
}

func (w *requestLog) Write(body []byte) (int, error) {
	if w.status == 0 {
		w.WriteHeader(http.StatusOK)
	}
	return w.ResponseWriter.Write(body)
}

func recordStaff(w http.ResponseWriter, staffID string) {
	if record, ok := w.(*requestLog); ok {
		record.staffID = staffID
	}
}

func (s *server) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	start := time.Now()
	var uuid [16]byte
	rand.Read(uuid[:])
	uuid[6] = uuid[6]&0x0f | 0x40
	uuid[8] = uuid[8]&0x3f | 0x80
	id := fmt.Sprintf("%x-%x-%x-%x-%x", uuid[:4], uuid[4:6], uuid[6:8], uuid[8:10], uuid[10:])
	w.Header().Set("X-Request-ID", id)
	record := &requestLog{ResponseWriter: w, clientContext: r.Context()}
	request := r.WithContext(core.WithRequestID(r.Context(), id))
	s.serve(record, request)
	r.Pattern = request.Pattern // Preserve ServeMux's match for outer middleware.
	route := r.Pattern
	if route == "" && r.Method != http.MethodConnect {
		// Host and origin checks can reject a request before the mux dispatches it.
		_, route = s.mux.Handler(r)
	}
	if route == "" || r.Method == http.MethodConnect {
		route = "unmatched"
	}
	status := record.status
	if status == 0 {
		status = http.StatusOK
	}
	attrs := []slog.Attr{slog.String("request_id", id), slog.String("facility", s.site.FacilityCode),
		slog.String("route", route), slog.Int64("duration_ms", time.Since(start).Milliseconds())}
	if record.clientDisconnected {
		attrs = append(attrs, slog.String("outcome", "client_disconnected"))
	} else {
		attrs = append(attrs, slog.Int("status", status))
	}
	if record.staffID != "" {
		attrs = append(attrs, slog.String("staff_id", record.staffID))
	}
	if record.code != "" {
		attrs = append(attrs, slog.String("code", record.code))
	}
	if record.sqlState != "" {
		attrs = append(attrs, slog.String("sqlstate", record.sqlState))
	}
	if record.errorType != "" {
		attrs = append(attrs, slog.String("error_type", record.errorType))
	}
	level := slog.LevelInfo
	if status >= 500 {
		level = slog.LevelError
	}
	s.site.Logger.LogAttrs(r.Context(), level, "http_request", attrs...)
}

func recordFailure(w http.ResponseWriter, err error) {
	record, ok := w.(*requestLog)
	if !ok {
		return
	}
	var pg *pgconn.PgError
	if errors.As(err, &pg) {
		record.sqlState = pg.Code
	} else {
		record.errorType = fmt.Sprintf("%T", err)
	}
}

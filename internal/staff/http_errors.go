package staff

import (
	"net/http"
	"strings"

	"github.com/nyashahama/casebaton/internal/staff/core"
)

func notFound(w http.ResponseWriter, _ *http.Request) {
	sendError(w, core.Problem(404, "not_found"))
}

// The generic API route would otherwise mask an existing route's method mismatch.
func (s *server) apiFallback(w http.ResponseWriter, r *http.Request) {
	var allowed []string
	for _, method := range []string{"GET", "POST"} {
		probe := r.Clone(r.Context())
		probe.Method = method
		if _, pattern := s.mux.Handler(probe); strings.HasPrefix(pattern, method+" /v1/") {
			allowed = append(allowed, method)
			if method == "GET" {
				allowed = append(allowed, "HEAD")
			}
		}
	}
	if len(allowed) > 0 {
		w.Header().Set("Allow", strings.Join(allowed, ", "))
		sendError(w, core.Problem(405, "method_not_allowed"))
		return
	}
	notFound(w, r)
}

// FileServer streams successful assets and byte ranges. Its error text uses the
// same public envelope as the staff pages and API.
type fileResponse struct {
	http.ResponseWriter
	failed bool
}

func (w *fileResponse) WriteHeader(status int) {
	if status < 400 {
		w.ResponseWriter.WriteHeader(status)
		return
	}
	w.failed = true
	w.Header().Del("Content-Length")
	code := "asset_unavailable"
	switch status {
	case http.StatusNotFound:
		code = "not_found"
	case http.StatusForbidden:
		code = "forbidden"
	case http.StatusRequestedRangeNotSatisfiable:
		code = "range_not_satisfiable"
	}
	sendError(w.ResponseWriter, core.Problem(status, code))
}
func (w *fileResponse) Write(p []byte) (int, error) {
	if w.failed {
		return len(p), nil
	}
	return w.ResponseWriter.Write(p)
}

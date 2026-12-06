package staff

import (
	"database/sql"
	"io/fs"
	"net/http"
)

// Handler serves staff pages and the API on the same origin.
func Handler(db *sql.DB, site LocalSite, assets fs.FS) http.Handler {
	s := newServer(db, site, assets)
	const prefix = "/v1/facilities/{facility}"
	s.mux.HandleFunc("POST "+prefix+"/imports", s.withStaff(importList))
	s.mux.HandleFunc("GET "+prefix+"/imports/{import}", s.withStaff(importStatus))
	s.mux.HandleFunc("GET "+prefix+"/worklist", s.withStaff(worklist))
	s.mux.HandleFunc("GET "+prefix+"/command-receipt", s.withStaff(func(r *http.Request, tx *sql.Tx, a Actor) (Reply, error) {
		if r.Header.Get("Command-Operation") != "import_list" {
			return Reply{}, problem(400, "unknown_operation")
		}
		return importReceipt(r, tx, a)
	}))
	return s
}

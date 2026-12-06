package staff

import (
	"database/sql"
	"encoding/hex"
	"net/http"
	"strings"
)

// Prefer the specific record when the route has one, then its parent for collection reads.
var auditPathKeys = map[string][]string{
	"case":                   {"case"},
	"roster_import":          {"import"},
	"opening":                {"opening"},
	"offer":                  {"offer"},
	"case_export":            {"export"},
	"booking_move":           {"move"},
	"contact_attempt":        {"move"},
	"contact_outcome":        {"attempt"},
	"booking":                {"booking"},
	"work_task":              {"task", "booking"},
	"source_observation":     {"source"},
	"source_issue":           {"issue", "source"},
	"intake_options":         {"source"},
	"identity_link_revision": {"entity", "source"},
	"recovery":               {"review"},
}

// Record the staff member and the record they opened. Keep form values out of the audit.
func auditAccess(r *http.Request, tx *sql.Tx, a Actor, kind, outcome string) error {
	ref := kind
	switch {
	case r.PathValue("facility") != a.FacilityCode:
		ref = "other_facility"
	case kind == "command_receipt":
		// Staff can choose a receipt key. A digest links attempts without storing their text.
		ref = hex.EncodeToString(digest(r.Header.Get("Idempotency-Key")))
	case kind == "session_report":
		ref = sessionReportAuditRef(r)
	case kind == "worklist":
		ref = hex.EncodeToString(digest(r.URL.Query().Get("sessionId")))
	default:
		for _, key := range auditPathKeys[kind] {
			if id := r.PathValue(key); fundingUUID.MatchString(id) {
				ref = strings.ToLower(id)
				break
			}
		}
	}
	return auditRecordAccess(r, tx, a, kind, ref, outcome)
}

func auditRecordAccess(r *http.Request, tx *sql.Tx, a Actor, kind, ref, outcome string) error {
	action := "read"
	lookup := kind == "identity_link_revision" && r.PathValue("entity") == ""
	if r.Method == http.MethodPost && kind != "command_receipt" && !lookup {
		action = "submit"
	}
	_, err := tx.ExecContext(r.Context(), `
		INSERT INTO audit_event (facility_id,principal_id,purpose,action,object_kind,object_ref,outcome,correlation_id)
		VALUES ($1,$2,'theatre coordination',$3,$4,$5,$6,gen_random_uuid())
	`, a.FacilityID, a.StaffID, action, kind, ref, outcome)
	return err
}

// The request has rolled back. Save its access decision in a separate transaction.
func (s *server) auditDenied(r *http.Request, a Actor, kind string, status int) error {
	outcome := "denied"
	if status == http.StatusNotFound {
		// A masked 404 covers both a missing record and one outside this person's scope.
		outcome = "unavailable"
	}
	tx, err := beginFacility(r.Context(), s.db, a.FacilityID)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if err := auditAccess(r, tx, a, kind, outcome); err != nil {
		return err
	}
	return tx.Commit()
}

package staff

import (
	"database/sql"
	"encoding/hex"
	"net/http"
	"strings"
)

// Record the staff member and the record they opened. Keep form values out of the audit.
func auditAccess(r *http.Request, tx *sql.Tx, a Actor, kind, outcome string) error {
	action := "read"
	if r.Method == http.MethodPost {
		action = "submit"
	}
	ref := kind
	switch {
	case r.PathValue("facility") != a.FacilityCode:
		ref = "other_facility"
	case kind == "case" || kind == "roster_import":
		id := r.PathValue("case")
		if kind == "roster_import" {
			id = r.PathValue("import")
		}
		if fundingUUID.MatchString(id) {
			ref = strings.ToLower(id)
		}
	case kind == "opening":
		if id := r.PathValue("opening"); fundingUUID.MatchString(id) {
			ref = strings.ToLower(id)
		}
	case kind == "offer":
		if id := r.PathValue("offer"); fundingUUID.MatchString(id) {
			ref = strings.ToLower(id)
		}
	case kind == "case_export":
		if id := r.PathValue("export"); fundingUUID.MatchString(id) {
			ref = strings.ToLower(id)
		}
	case kind == "booking_move" || kind == "contact_attempt":
		if id := r.PathValue("move"); fundingUUID.MatchString(id) {
			ref = strings.ToLower(id)
		}
	case kind == "contact_outcome":
		if id := r.PathValue("attempt"); fundingUUID.MatchString(id) {
			ref = strings.ToLower(id)
		}
	case kind == "booking":
		if id := r.PathValue("booking"); fundingUUID.MatchString(id) {
			ref = strings.ToLower(id)
		}
	case kind == "command_receipt":
		// Staff can choose a receipt key. A digest links attempts without storing their text.
		ref = hex.EncodeToString(digest(r.Header.Get("Idempotency-Key")))
	case kind == "source_observation":
		if id := r.PathValue("source"); fundingUUID.MatchString(id) {
			ref = strings.ToLower(id)
		}
	case kind == "session_report":
		ref = sessionReportAuditRef(r)
	case kind == "worklist":
		ref = hex.EncodeToString(digest(r.URL.Query().Get("sessionId")))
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

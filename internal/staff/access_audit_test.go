package staff

import (
	"database/sql"
	"testing"
)

func checkAuditAccess(t *testing.T, db *sql.DB, staff int, action, kind, reference, outcome string) {
	t.Helper()
	var found bool
	err := db.QueryRowContext(t.Context(), `
		SELECT EXISTS (SELECT FROM casebaton.audit_event WHERE
		    (facility_id,principal_id,action,object_kind,object_ref,outcome)=($1,$2,$3,$4,$5,$6))
	`, fundingTestID(1), fundingTestID(staff), action, kind, reference, outcome).Scan(&found)
	if err != nil || !found {
		t.Errorf("missing audit for staff %d %s %s %s (%s): %v", staff, action, kind, reference, outcome, err)
	}
}

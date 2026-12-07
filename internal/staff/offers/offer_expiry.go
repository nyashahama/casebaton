package offers

import (
	"context"
	"database/sql"

	"github.com/nyashahama/casebaton/internal/staff/core"
)

// ExpireDueOffers closes one batch of unanswered offers and returns the number closed.
func ExpireDueOffers(ctx context.Context, db *sql.DB, facilityID string) (int64, error) {
	tx, err := core.BeginFacility(ctx, db, facilityID)
	if err != nil {
		return 0, err
	}
	defer tx.Rollback()

	// Skip offers another worker or clerk has locked. Expiry and claim release share one commit.
	result, err := tx.ExecContext(ctx, `
		WITH due AS (
			SELECT id FROM offer WHERE facility_id=$1 AND state='open' AND expires_at<=statement_timestamp()
			ORDER BY expires_at,id LIMIT 20 FOR UPDATE SKIP LOCKED
		), expired AS (
			UPDATE offer o SET state='expired',version=o.version+1
			FROM due WHERE (o.facility_id,o.id)=($1,due.id) RETURNING o.id
		)
		INSERT INTO audit_event (facility_id,principal_id,purpose,action,object_kind,object_ref,outcome,correlation_id)
		SELECT $1,(
			SELECT id FROM staff WHERE facility_id=$1 AND issuer='urn:casebaton:service'
			AND subject='offer-expiry' AND principal_kind='service' AND inactive_at IS NULL
		),'theatre coordination','expire_offer','offer',id::text,'recorded',gen_random_uuid()
		FROM expired
	`, facilityID)
	if err != nil {
		return 0, err
	}
	// A missing service identity fails the audit insert and leaves every claim in place.
	count, err := result.RowsAffected()
	if err != nil {
		return 0, err
	}
	if err := tx.Commit(); err != nil {
		return 0, err
	}
	return count, nil
}

package offers

import (
	"context"
	"database/sql"

	"github.com/nyashahama/casebaton/internal/staff/core"
)

// LapsedOpeningReason is the withdrawal reason recorded when an opening's offer window closes unused.
const LapsedOpeningReason = "window_closed"

// WithdrawLapsedOpenings withdraws one batch of staffed openings whose usable time has passed
// and returns the number withdrawn. An opening with an open offer or a move still in progress
// is left for staff: the booking protocol keeps both intervals protected until readback.
// Withdrawal closes the opening's unfinished evidence tasks (see close_opening_work in
// db/migrations/025_close_opening_work.sql).
func WithdrawLapsedOpenings(ctx context.Context, db *sql.DB, facilityID string) (int64, error) {
	tx, err := core.BeginFacility(ctx, db, facilityID)
	if err != nil {
		return 0, err
	}
	defer tx.Rollback()

	// The expiry service identity withdraws the opening, so the audit names who acted.
	result, err := tx.ExecContext(ctx, `
		WITH service AS (
			SELECT id FROM staff WHERE facility_id=$1 AND issuer='urn:casebaton:service'
			AND subject='offer-expiry' AND principal_kind='service' AND inactive_at IS NULL
		), due AS (
			SELECT n.id FROM opening n
			WHERE n.facility_id=$1 AND n.state='staffed' AND n.usable_until<=statement_timestamp()
			  AND NOT EXISTS (SELECT FROM offer o WHERE (o.facility_id,o.opening_id)=(n.facility_id,n.id) AND o.state='open')
			  AND NOT EXISTS (
			      SELECT FROM booking_move m JOIN offer o ON (o.facility_id,o.id)=(m.facility_id,m.offer_id)
			      WHERE (o.facility_id,o.opening_id)=(n.facility_id,n.id)
			        AND m.state IN ('prepared','submitted','unknown','conflict'))
			ORDER BY n.usable_until,n.id LIMIT 20 FOR UPDATE OF n SKIP LOCKED
		), lapsed AS (
			UPDATE opening n SET state='withdrawn',version=n.version+1,withdrawn_by_staff_id=service.id,
			    withdrawn_at=clock_timestamp(),withdrawal_reason=$2
			FROM due, service WHERE (n.facility_id,n.id)=($1,due.id) RETURNING n.id
		)
		INSERT INTO audit_event (facility_id,principal_id,purpose,action,object_kind,object_ref,outcome,correlation_id)
		SELECT $1,(SELECT id FROM service),'theatre coordination','withdraw_opening','opening',id::text,'recorded',gen_random_uuid()
		FROM lapsed
	`, facilityID, LapsedOpeningReason)
	if err != nil {
		return 0, err
	}
	count, err := result.RowsAffected()
	if err != nil {
		return 0, err
	}
	if err := tx.Commit(); err != nil {
		return 0, err
	}
	return count, nil
}

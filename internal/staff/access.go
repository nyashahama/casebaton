// Package staff serves the theatre clerk and funding liaison from one site.
package staff

import (
	"context"
	"database/sql"
	"net/http"

	"github.com/jackc/pgx/v5/pgtype"
)

// Actor comes from the staff session. Request fields cannot select an identity.
type Actor struct {
	EffectsFenced                              bool
	FacilityID, FacilityCode, StaffID, Subject string
	RecoveryGeneration                         int64
}

// Reply is sent after commit so a browser never sees success for a rolled-back write.
type Reply struct {
	Status int
	Body   any
	Header http.Header
}
type endpoint func(*http.Request, *sql.Tx, Actor) (Reply, error)

type requestError struct {
	status int
	code   string
}

func (e requestError) Error() string        { return e.code }
func problem(status int, code string) error { return requestError{status, code} }

// beginFacility keeps the site on this transaction only, even when a pool reuses the connection.
func beginFacility(ctx context.Context, db *sql.DB, facilityID string) (*sql.Tx, error) {
	tx, err := db.BeginTx(ctx, &sql.TxOptions{Isolation: sql.LevelReadCommitted})
	if err != nil {
		return nil, err
	}
	if _, err = tx.ExecContext(ctx, "SELECT set_config('app.facility',$1,true), set_config('search_path','casebaton,public',true)", facilityID); err != nil {
		tx.Rollback()
		return nil, err
	}
	return tx, nil
}

func allowed(ctx context.Context, tx *sql.Tx, a Actor, capability, scope string, target any) (bool, error) {
	var ok bool
	err := tx.QueryRowContext(ctx, "SELECT staff_allowed($1,$2,$3,$4)", a.StaffID, capability, scope, target).Scan(&ok)
	return ok, err
}

func hasFacility(ctx context.Context, tx *sql.Tx, a Actor, capability string) (bool, error) {
	return allowed(ctx, tx, a, capability, "facility", a.FacilityID)
}

func requireSource(ctx context.Context, tx *sql.Tx, a Actor, capability, sourceID string) error {
	ok, err := allowed(ctx, tx, a, capability, "source", sourceID)
	if err != nil {
		return err
	}
	if !ok {
		return problem(403, "not_permitted")
	}
	return nil
}

// requireCase hides cases outside the reader's scope. A visible case can still be read-only.
func requireCase(ctx context.Context, tx *sql.Tx, a Actor, capability, caseID string) error {
	var id pgtype.UUID
	if err := id.Scan(caseID); err != nil || !id.Valid {
		return problem(404, "not_found")
	}
	ok, err := allowed(ctx, tx, a, "view_case", "case", caseID)
	if err != nil {
		return err
	}
	if !ok {
		return problem(404, "not_found")
	}
	if capability == "view_case" {
		return nil
	}
	ok, err = allowed(ctx, tx, a, capability, "case", caseID)
	if err != nil {
		return err
	}
	if !ok {
		return problem(403, "not_permitted")
	}
	return nil
}

package core

import (
	"context"
	"database/sql"
	"errors"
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
type Endpoint func(*http.Request, *sql.Tx, Actor) (Reply, error)

// ErrorBody is the common envelope for API failures. Some workflows add recovery details.
type ErrorBody struct {
	Code string `json:"code"`
}

func (e ErrorBody) ProblemCode() string { return e.Code }

type RequestError struct {
	Status int
	Code   string
}

func (e RequestError) Error() string        { return e.Code }
func Problem(status int, code string) error { return RequestError{status, code} }

type requestIDKey struct{}

// WithRequestID supplies the server-generated ID to all audit writes in this request.
func WithRequestID(ctx context.Context, id string) context.Context {
	return context.WithValue(ctx, requestIDKey{}, id)
}

// BeginFacility keeps the site on this transaction only, even when a pool reuses the connection.
func BeginFacility(ctx context.Context, db *sql.DB, facilityID string) (*sql.Tx, error) {
	tx, err := db.BeginTx(ctx, &sql.TxOptions{Isolation: sql.LevelReadCommitted})
	if err != nil {
		return nil, err
	}
	requestID, _ := ctx.Value(requestIDKey{}).(string)
	if _, err = tx.ExecContext(ctx, "SELECT set_config('app.facility',$1,true), set_config('search_path','casebaton,public',true), set_config('app.request_id',$2,true)", facilityID, requestID); err != nil {
		tx.Rollback()
		return nil, err
	}
	return tx, nil
}

func Allowed(ctx context.Context, tx *sql.Tx, a Actor, capability, scope string, target any) (bool, error) {
	var ok bool
	err := tx.QueryRowContext(ctx, "SELECT staff_allowed($1,$2,$3,$4)", a.StaffID, capability, scope, target).Scan(&ok)
	return ok, err
}

func HasFacility(ctx context.Context, tx *sql.Tx, a Actor, capability string) (bool, error) {
	return Allowed(ctx, tx, a, capability, "facility", a.FacilityID)
}

func RequireSource(ctx context.Context, tx *sql.Tx, a Actor, capability, sourceID string) error {
	ok, err := Allowed(ctx, tx, a, capability, "source", sourceID)
	if err != nil {
		return err
	}
	if !ok {
		return Problem(403, "not_permitted")
	}
	return nil
}

// RequireCase hides cases outside the reader's scope. A visible case can still be read-only.
func RequireCase(ctx context.Context, tx *sql.Tx, a Actor, capability, caseID string) error {
	var id pgtype.UUID
	if err := id.Scan(caseID); err != nil || !id.Valid {
		return Problem(404, "not_found")
	}
	ok, err := Allowed(ctx, tx, a, "view_case", "case", caseID)
	if err != nil {
		return err
	}
	if !ok {
		return Problem(404, "not_found")
	}
	if capability == "view_case" {
		return nil
	}
	ok, err = Allowed(ctx, tx, a, capability, "case", caseID)
	if err != nil {
		return err
	}
	if !ok {
		return Problem(403, "not_permitted")
	}
	return nil
}

// HoldCaseAccess locks the case row before checking access, because a practice can change
// while the grant and assignment are still active.
func HoldCaseAccess(ctx context.Context, tx *sql.Tx, a Actor, capability, caseID string) error {
	var found string
	err := tx.QueryRowContext(ctx, "SELECT id FROM operative_case WHERE (facility_id,id)=($1,$2) FOR SHARE",
		a.FacilityID, caseID).Scan(&found)
	if errors.Is(err, sql.ErrNoRows) {
		return Problem(404, "not_found")
	}
	if err != nil {
		return err
	}
	return RequireCase(ctx, tx, a, capability, caseID)
}

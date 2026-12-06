package staff

import (
	"context"
	"database/sql"
	"errors"
	"net/http"
	"strings"
)

const withdrawOpeningOperation = "withdraw_opening"

func withdrawOpening(r *http.Request, tx *sql.Tx, a Actor) (Reply, error) {
	id := strings.ToLower(r.PathValue("opening"))
	if !fundingUUID.MatchString(id) {
		return Reply{}, problem(http.StatusNotFound, "not_found")
	}
	version, err := fundingExpectedVersion(r)
	if err != nil {
		return Reply{}, err
	}
	var input struct {
		Reason string `json:"reason"`
	}
	if err := readCommandBody(r, &input); err != nil {
		return Reply{}, err
	}
	input.Reason = strings.TrimSpace(input.Reason)
	if input.Reason == "" || len(input.Reason) > 512 || strings.ContainsRune(input.Reason, 0) {
		return Reply{}, problem(http.StatusUnprocessableEntity, "withdrawal_reason_required")
	}
	intent := struct {
		OpeningID string
		Version   int64
		Reason    string
	}{id, version, input.Reason}
	return runSiteCommand(r, tx, a, withdrawOpeningOperation, "opening", intent, func() (siteCommandResult, error) {
		ctx := r.Context()
		// Lock the opening before touching offers. An acceptance must see the same capacity state.
		var state string
		var current int64
		err := tx.QueryRowContext(ctx, `
			SELECT state,version FROM opening WHERE (facility_id,id)=($1,$2) FOR UPDATE
		`, a.FacilityID, id).Scan(&state, &current)
		if errors.Is(err, sql.ErrNoRows) {
			return siteCommandResult{}, problem(http.StatusNotFound, "not_found")
		}
		if err != nil {
			return siteCommandResult{}, err
		}
		if version != current {
			return siteCommandResult{}, problem(http.StatusPreconditionFailed, "version_changed")
		}
		if state != "staffed" {
			return siteCommandResult{}, problem(http.StatusConflict, "opening_not_staffed")
		}
		_, err = tx.ExecContext(ctx, `
			UPDATE opening SET state='withdrawn',version=version+1,withdrawn_by_staff_id=$3,
			    withdrawn_at=clock_timestamp(),withdrawal_reason=$4 WHERE (facility_id,id)=($1,$2)
		`, a.FacilityID, id, a.StaffID, input.Reason)
		if err != nil {
			return siteCommandResult{}, err
		}
		// The existing offer trigger releases claims only for offers that have yet to be accepted.
		closed, err := tx.ExecContext(ctx, `
			UPDATE offer SET state='withdrawn',version=version+1
			WHERE (facility_id,opening_id)=($1,$2) AND state='open'
		`, a.FacilityID, id)
		if err != nil {
			return siteCommandResult{}, err
		}
		offers, err := closed.RowsAffected()
		if err != nil {
			return siteCommandResult{}, err
		}
		moves, err := reviewMovesForWithdrawnOpening(ctx, tx, a, id, input.Reason)
		return siteCommandResult{target: id, body: map[string]any{
			"openingId": id, "state": "withdrawn", "version": current + 1,
			"offersClosed": offers, "movesToReview": moves,
		}}, err
	})
}

// The caller holds the opening lock. Move commands take that same lock before changing a move.
func reviewMovesForWithdrawnOpening(ctx context.Context, tx *sql.Tx, a Actor, openingID, reason string) (int, error) {
	rows, err := tx.QueryContext(ctx, `
		SELECT m.id,m.case_id,m.state,m.reconciliation_owner_staff_id
		FROM booking_move m JOIN offer o ON (o.facility_id,o.id)=(m.facility_id,m.offer_id)
		WHERE (o.facility_id,o.opening_id)=($1,$2) AND m.state IN ('prepared','submitted','unknown','conflict')
		ORDER BY m.case_id,m.id
	`, a.FacilityID, openingID)
	if err != nil {
		return 0, err
	}
	defer rows.Close()
	var moves []moveRecord
	for rows.Next() {
		var m moveRecord
		if err := rows.Scan(&m.ID, &m.CaseID, &m.State, &m.ownerID); err != nil {
			return 0, err
		}
		moves = append(moves, m)
	}
	if err := rows.Err(); err != nil {
		return 0, err
	}

	pending := 0
	for i := range moves {
		if _, _, err := deferMoveForReview(ctx, tx, a, &moves[i], openingID, reason); err != nil {
			return 0, err
		}
		if moves[i].State != "withdrawn" {
			pending++
		}
	}
	return pending, nil
}

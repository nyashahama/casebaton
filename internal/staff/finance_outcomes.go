package staff

import (
	"database/sql"
	"errors"
	"net/http"
	"time"
)

type financeSettlementInput struct {
	PostingID           string `json:"postingId"`
	SourceObservationID string `json:"sourceObservationId"`
	SettledOn           string `json:"settledOn"`
}

func (in *financeSettlementInput) valid() bool {
	date, err := time.Parse(time.DateOnly, in.SettledOn)
	return err == nil && date.Year() > 0 && outcomeID(&in.PostingID, true) && outcomeID(&in.SourceObservationID, true)
}

func appendFinancePosting(r *http.Request, tx *sql.Tx, a Actor, caseID string, in financePostingInput) (siteCommandResult, error) {
	var result siteCommandResult
	epoch, namespace, observed, err := readOutcomeSource(r, tx, a, in.SourceObservationID, financeWitnessKind)
	if err != nil {
		return result, err
	}
	var postingID string
	err = tx.QueryRowContext(r.Context(), `
		INSERT INTO finance_posting (facility_id,case_id,epoch_id,ledger_namespace,posting_ref,
			source_observation_id,kind,currency,amount_minor,posted_on,settled_on,reverses_posting_id)
		SELECT $1,$2,$3,$4,$5,$6,$7,$8,$9,$10::text::date,nullif($11,'')::date,nullif($12,'')::uuid
		FROM facility
		WHERE id=$1 AND coalesce(nullif($11,'')::date,$10::text::date) <= ($13::timestamptz AT TIME ZONE timezone)::date
		RETURNING id
	`, a.FacilityID, caseID, epoch, namespace, in.PostingRef, in.SourceObservationID, in.Kind, in.Currency,
		in.AmountMinor, in.PostedOn, in.SettledOn, in.ReversesPostingID, observed).Scan(&postingID)
	if errors.Is(err, sql.ErrNoRows) {
		return result, problem(http.StatusUnprocessableEntity, "posting_after_observation")
	}
	if err != nil {
		return result, outcomeConstraint(err)
	}
	return siteCommandResult{target: postingID, body: map[string]any{
		"kind": "finance", "postingId": postingID, "postingKind": in.Kind, "amountMinor": in.AmountMinor, "currency": in.Currency,
	}}, nil
}

func appendFinanceSettlement(r *http.Request, tx *sql.Tx, a Actor, caseID string, in financeSettlementInput) (siteCommandResult, error) {
	var settlementID string
	err := tx.QueryRowContext(r.Context(), `
		INSERT INTO finance_settlement (facility_id,posting_id,source_observation_id,settled_on,verified_by_staff_id)
		SELECT facility_id,id,$4,$5::text::date,$6 FROM finance_posting
		WHERE (facility_id,case_id,id)=($1,$2,$3)
		RETURNING id
	`, a.FacilityID, caseID, in.PostingID, in.SourceObservationID, in.SettledOn, a.StaffID).Scan(&settlementID)
	if errors.Is(err, sql.ErrNoRows) {
		return siteCommandResult{}, problem(http.StatusNotFound, "not_found")
	}
	if err != nil {
		return siteCommandResult{}, outcomeConstraint(err)
	}
	return siteCommandResult{target: settlementID, body: map[string]any{
		"kind": "finance_settlement", "settlementId": settlementID, "postingId": in.PostingID, "settledOn": in.SettledOn,
	}}, nil
}

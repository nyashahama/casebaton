package staff

import (
	"database/sql"
	"encoding/json"
	"errors"
	"net/http"
	"sort"
	"strings"
	"time"

	"github.com/jackc/pgx/v5/pgconn"
)

const registerOutcomeOperation = "record_register_outcome"
const financePostingOperation = "record_finance_posting"
const financeSettlementOperation = "record_finance_settlement"

type caseOutcomeInput struct {
	Kind              string                  `json:"kind"`
	Register          *registerOutcomeInput   `json:"register,omitempty"`
	Finance           *financePostingInput    `json:"finance,omitempty"`
	FinanceSettlement *financeSettlementInput `json:"financeSettlement,omitempty"`
}

type registerOutcomeInput struct {
	SourceObservationID string    `json:"sourceObservationId"`
	OperationRef        string    `json:"operationRef"`
	PreviousRevisionID  string    `json:"previousRevisionId,omitempty"`
	PreviousCaseID      string    `json:"previousCaseId,omitempty"`
	CaseCorrectionRef   string    `json:"caseCorrectionRef,omitempty"`
	SessionID           string    `json:"sessionId"`
	BookingID           string    `json:"bookingId,omitempty"`
	MoveID              string    `json:"moveId,omitempty"`
	ProcedureCode       string    `json:"procedureCode"`
	Side                string    `json:"side"`
	Disposition         string    `json:"disposition"`
	HappenedAt          time.Time `json:"happenedAt"`
}

type financePostingInput struct {
	SourceObservationID string `json:"sourceObservationId"`
	PostingRef          string `json:"postingRef"`
	Kind                string `json:"kind"`
	Currency            string `json:"currency"`
	AmountMinor         int64  `json:"amountMinor"`
	PostedOn            string `json:"postedOn"`
	SettledOn           string `json:"settledOn,omitempty"`
	ReversesPostingID   string `json:"reversesPostingId,omitempty"`
}

func outcomeID(value *string, required bool) bool {
	*value = strings.ToLower(*value)
	return (!required && *value == "") || fundingUUID.MatchString(*value)
}

func outcomeReference(value *string, required bool) bool {
	*value = strings.TrimSpace(*value)
	return (!required && *value == "") || validMoveReference(*value)
}

func (in *registerOutcomeInput) valid() bool {
	switch in.Disposition {
	case "completed", "cancelled", "deferred", "voided":
	default:
		return false
	}
	reassigning := in.PreviousCaseID != ""
	if reassigning != (in.CaseCorrectionRef != "") || (reassigning && in.PreviousRevisionID == "") {
		return false
	}
	in.HappenedAt = in.HappenedAt.UTC()
	return !in.HappenedAt.IsZero() &&
		outcomeID(&in.SourceObservationID, true) && outcomeID(&in.SessionID, true) &&
		outcomeID(&in.PreviousRevisionID, false) && outcomeID(&in.PreviousCaseID, false) &&
		outcomeID(&in.BookingID, false) && outcomeID(&in.MoveID, false) &&
		outcomeReference(&in.OperationRef, true) && outcomeReference(&in.CaseCorrectionRef, reassigning) &&
		outcomeReference(&in.ProcedureCode, true) && outcomeReference(&in.Side, true)
}

func (in *financePostingInput) valid() bool {
	switch in.Kind {
	case "collection", "consumables", "lens", "staffing", "overtime", "coordination", "service", "reversal":
	default:
		return false
	}
	const date = "2006-01-02"
	posted, err := time.Parse(date, in.PostedOn)
	if err != nil || posted.Year() < 1 {
		return false
	}
	if in.SettledOn != "" {
		settled, err := time.Parse(date, in.SettledOn)
		if err != nil || settled.Before(posted) {
			return false
		}
	}
	if len(in.Currency) != 3 {
		return false
	}
	for _, letter := range in.Currency {
		if letter < 'A' || letter > 'Z' {
			return false
		}
	}
	reversing := in.Kind == "reversal"
	return in.AmountMinor != 0 && reversing == (in.AmountMinor < 0) && reversing == (in.ReversesPostingID != "") &&
		outcomeID(&in.SourceObservationID, true) && outcomeID(&in.ReversesPostingID, reversing) &&
		outcomeReference(&in.PostingRef, true)
}

func postCaseOutcome(r *http.Request, tx *sql.Tx, a Actor) (Reply, error) {
	caseID := strings.ToLower(r.PathValue("case"))
	ctx := r.Context()
	if err := requireCase(ctx, tx, a, "view_case", caseID); err != nil {
		return Reply{}, err
	}
	var input caseOutcomeInput
	if err := readCommandBody(r, &input); err != nil {
		return Reply{}, err
	}
	var operation, capability, objectKind, previousCaseID string
	switch {
	case input.Kind == "register" && input.Register != nil && input.Finance == nil && input.FinanceSettlement == nil && input.Register.valid():
		operation, capability, objectKind = registerOutcomeOperation, registerOutcomeOperation, "operative_register_revision"
		previousCaseID = input.Register.PreviousCaseID
	case input.Kind == "finance" && input.Finance != nil && input.Register == nil && input.FinanceSettlement == nil && input.Finance.valid():
		operation, capability, objectKind = financePostingOperation, financePostingOperation, "finance_posting"
	case input.Kind == "finance_settlement" && input.FinanceSettlement != nil && input.Register == nil && input.Finance == nil && input.FinanceSettlement.valid():
		operation, capability, objectKind = financeSettlementOperation, financePostingOperation, "finance_settlement"
	default:
		return Reply{}, problem(http.StatusUnprocessableEntity, "invalid_outcome")
	}
	if previousCaseID == caseID {
		return Reply{}, problem(http.StatusUnprocessableEntity, "invalid_case_correction")
	}
	caseIDs := []string{caseID}
	if previousCaseID != "" {
		caseIDs = append(caseIDs, previousCaseID)
		sort.Strings(caseIDs)
	}
	// Lock in case-ID order for reviewed corrections that transfer the case link.
	var current int64
	for _, id := range caseIDs {
		if err := requireCase(ctx, tx, a, capability, id); err != nil {
			return Reply{}, err
		}
		var version int64
		err := tx.QueryRowContext(ctx, `
			SELECT version FROM operative_case WHERE (facility_id,id)=($1,$2) FOR UPDATE
		`, a.FacilityID, id).Scan(&version)
		if err != nil {
			return Reply{}, err
		}
		if err := requireCase(ctx, tx, a, capability, id); err != nil {
			return Reply{}, err
		}
		if id == caseID {
			current = version
		}
	}
	expected, err := fundingExpectedVersion(r)
	if err != nil {
		return Reply{}, err
	}
	intent := struct {
		CaseID  string
		Version int64
		Outcome caseOutcomeInput
	}{caseID, expected, input}
	return runAuthorizedCommand(r, tx, a, operation, objectKind, intent, http.StatusCreated, nil, func() (siteCommandResult, error) {
		if current != expected {
			return siteCommandResult{}, problem(http.StatusPreconditionFailed, "version_changed")
		}
		var result siteCommandResult
		var err error
		switch operation {
		case registerOutcomeOperation:
			result, err = appendRegisterOutcome(r, tx, a, caseID, *input.Register)
		case financePostingOperation:
			result, err = appendFinancePosting(r, tx, a, caseID, *input.Finance)
		case financeSettlementOperation:
			result, err = appendFinanceSettlement(r, tx, a, caseID, *input.FinanceSettlement)
		}
		if err != nil {
			return siteCommandResult{}, err
		}
		if _, err := tx.ExecContext(ctx, `UPDATE operative_case SET version=version+1 WHERE facility_id=$1 AND id=ANY($2::uuid[])`,
			a.FacilityID, caseIDs); err != nil {
			return siteCommandResult{}, err
		}
		result.body["caseId"] = caseID
		result.body["caseVersion"] = current + 1
		if previousCaseID != "" {
			result.body["previousCaseId"] = previousCaseID
		}
		return result, nil
	})
}

func caseOutcomeReceipt(r *http.Request, tx *sql.Tx, a Actor, operation string) (Reply, error) {
	reply, err := readAuthorizedReceipt(r, tx, a, operation, nil)
	if err != nil {
		return Reply{}, err
	}
	var saved struct {
		CaseID         string `json:"caseId"`
		PreviousCaseID string `json:"previousCaseId"`
	}
	if err := json.Unmarshal(reply.Body.(json.RawMessage), &saved); err != nil {
		return Reply{}, err
	}
	caseIDs := []string{saved.CaseID}
	if saved.PreviousCaseID != "" {
		caseIDs = append(caseIDs, saved.PreviousCaseID)
		sort.Strings(caseIDs)
	}
	capability := operation
	if operation == financeSettlementOperation {
		capability = financePostingOperation
	}
	for _, id := range caseIDs {
		if err := holdFundingCaseAccess(r.Context(), tx, a, capability, id); err != nil {
			return Reply{}, err
		}
	}
	return reply, nil
}

// The reference is resolved in its recorded source's namespace and epoch.
func readOutcomeSource(r *http.Request, tx *sql.Tx, a Actor, id, kind string) (epoch, namespace string, observed time.Time, err error) {
	err = tx.QueryRowContext(r.Context(), `
		SELECT o.epoch_id,s.namespace,o.observed_at FROM source_observation o
		JOIN source_epoch e ON (e.facility_id,e.id)=(o.facility_id,o.epoch_id)
		JOIN source_system s ON (s.facility_id,s.id)=(e.facility_id,e.source_id)
		WHERE (o.facility_id,o.id,o.observation_kind)=($1,$2,$3) AND o.observed_at<=clock_timestamp()
	`, a.FacilityID, id, kind).Scan(&epoch, &namespace, &observed)
	if errors.Is(err, sql.ErrNoRows) {
		err = problem(http.StatusUnprocessableEntity, "outcome_source_unavailable")
	}
	return
}

func outcomeConstraint(err error) error {
	var pg *pgconn.PgError
	if errors.As(err, &pg) {
		switch pg.Code {
		case "23505":
			return problem(http.StatusConflict, "outcome_already_recorded")
		case "23503", "23514":
			return problem(http.StatusUnprocessableEntity, "outcome_evidence_mismatch")
		}
	}
	return err
}

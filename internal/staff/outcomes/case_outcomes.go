package outcomes

import (
	"database/sql"
	"encoding/json"
	"errors"
	"net/http"
	"sort"
	"strings"
	"time"

	"github.com/jackc/pgx/v5/pgconn"

	"github.com/nyashahama/casebaton/internal/staff/core"
)

const RegisterOutcomeOperation = "record_register_outcome"
const FinancePostingOperation = "record_finance_posting"
const FinanceSettlementOperation = "record_finance_settlement"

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

func outcomeReference(value *string, required bool) bool {
	*value = strings.TrimSpace(*value)
	return (!required && *value == "") || core.ValidReference(*value)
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
		core.NormalizeID(&in.SourceObservationID, true) && core.NormalizeID(&in.SessionID, true) &&
		core.NormalizeID(&in.PreviousRevisionID, false) && core.NormalizeID(&in.PreviousCaseID, false) &&
		core.NormalizeID(&in.BookingID, false) && core.NormalizeID(&in.MoveID, false) &&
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
		core.NormalizeID(&in.SourceObservationID, true) && core.NormalizeID(&in.ReversesPostingID, reversing) &&
		outcomeReference(&in.PostingRef, true)
}

func PostCaseOutcome(r *http.Request, tx *sql.Tx, a core.Actor) (core.Reply, error) {
	caseID := strings.ToLower(r.PathValue("case"))
	ctx := r.Context()
	if err := core.RequireCase(ctx, tx, a, "view_case", caseID); err != nil {
		return core.Reply{}, err
	}
	var input caseOutcomeInput
	if err := core.ReadCommandBody(r, &input); err != nil {
		return core.Reply{}, err
	}
	var operation, capability, objectKind, previousCaseID string
	switch {
	case input.Kind == "register" && input.Register != nil && input.Finance == nil && input.FinanceSettlement == nil && input.Register.valid():
		operation, capability, objectKind = RegisterOutcomeOperation, RegisterOutcomeOperation, "operative_register_revision"
		previousCaseID = input.Register.PreviousCaseID
	case input.Kind == "finance" && input.Finance != nil && input.Register == nil && input.FinanceSettlement == nil && input.Finance.valid():
		operation, capability, objectKind = FinancePostingOperation, FinancePostingOperation, "finance_posting"
	case input.Kind == "finance_settlement" && input.FinanceSettlement != nil && input.Register == nil && input.Finance == nil && input.FinanceSettlement.valid():
		operation, capability, objectKind = FinanceSettlementOperation, FinancePostingOperation, "finance_settlement"
	default:
		return core.Reply{}, core.Problem(http.StatusUnprocessableEntity, "invalid_outcome")
	}
	if previousCaseID == caseID {
		return core.Reply{}, core.Problem(http.StatusUnprocessableEntity, "invalid_case_correction")
	}
	caseIDs := []string{caseID}
	if previousCaseID != "" {
		caseIDs = append(caseIDs, previousCaseID)
		sort.Strings(caseIDs)
	}
	// Lock in case-ID order for reviewed corrections that transfer the case link.
	var current int64
	for _, id := range caseIDs {
		if err := core.RequireCase(ctx, tx, a, capability, id); err != nil {
			return core.Reply{}, err
		}
		var version int64
		err := tx.QueryRowContext(ctx, `
			SELECT version FROM operative_case WHERE (facility_id,id)=($1,$2) FOR UPDATE
		`, a.FacilityID, id).Scan(&version)
		if err != nil {
			return core.Reply{}, err
		}
		if err := core.RequireCase(ctx, tx, a, capability, id); err != nil {
			return core.Reply{}, err
		}
		if id == caseID {
			current = version
		}
	}
	expected, err := core.ExpectedVersion(r)
	if err != nil {
		return core.Reply{}, err
	}
	intent := struct {
		CaseID  string
		Version int64
		Outcome caseOutcomeInput
	}{caseID, expected, input}
	return core.RunAuthorizedCommand(r, tx, a, operation, objectKind, intent, http.StatusCreated, nil, func() (core.CommandResult, error) {
		if current != expected {
			return core.CommandResult{}, core.Problem(http.StatusPreconditionFailed, "version_changed")
		}
		var result core.CommandResult
		var err error
		switch operation {
		case RegisterOutcomeOperation:
			result, err = appendRegisterOutcome(r, tx, a, caseID, *input.Register)
		case FinancePostingOperation:
			result, err = appendFinancePosting(r, tx, a, caseID, *input.Finance)
		case FinanceSettlementOperation:
			result, err = appendFinanceSettlement(r, tx, a, caseID, *input.FinanceSettlement)
		}
		if err != nil {
			return core.CommandResult{}, err
		}
		if _, err := tx.ExecContext(ctx, `UPDATE operative_case SET version=version+1 WHERE facility_id=$1 AND id=ANY($2::uuid[])`,
			a.FacilityID, caseIDs); err != nil {
			return core.CommandResult{}, err
		}
		result.Body["caseId"] = caseID
		result.Body["caseVersion"] = current + 1
		if previousCaseID != "" {
			result.Body["previousCaseId"] = previousCaseID
		}
		return result, nil
	})
}

func CaseOutcomeReceipt(r *http.Request, tx *sql.Tx, a core.Actor, operation string) (core.Reply, error) {
	reply, err := core.ReadAuthorizedReceipt(r, tx, a, operation, nil)
	if err != nil {
		return core.Reply{}, err
	}
	var saved struct {
		CaseID         string `json:"caseId"`
		PreviousCaseID string `json:"previousCaseId"`
	}
	if err := json.Unmarshal(reply.Body.(json.RawMessage), &saved); err != nil {
		return core.Reply{}, err
	}
	caseIDs := []string{saved.CaseID}
	if saved.PreviousCaseID != "" {
		caseIDs = append(caseIDs, saved.PreviousCaseID)
		sort.Strings(caseIDs)
	}
	capability := operation
	if operation == FinanceSettlementOperation {
		capability = FinancePostingOperation
	}
	for _, id := range caseIDs {
		if err := core.HoldCaseAccess(r.Context(), tx, a, capability, id); err != nil {
			return core.Reply{}, err
		}
	}
	return reply, nil
}

// The reference is resolved in its recorded source's namespace and epoch.
func readOutcomeSource(r *http.Request, tx *sql.Tx, a core.Actor, id, kind string) (epoch, namespace string, observed time.Time, err error) {
	err = tx.QueryRowContext(r.Context(), `
		SELECT o.epoch_id,s.namespace,o.observed_at FROM source_observation o
		JOIN source_epoch e ON (e.facility_id,e.id)=(o.facility_id,o.epoch_id)
		JOIN source_system s ON (s.facility_id,s.id)=(e.facility_id,e.source_id)
		WHERE (o.facility_id,o.id,o.observation_kind)=($1,$2,$3) AND o.observed_at<=clock_timestamp()
	`, a.FacilityID, id, kind).Scan(&epoch, &namespace, &observed)
	if errors.Is(err, sql.ErrNoRows) {
		err = core.Problem(http.StatusUnprocessableEntity, "outcome_source_unavailable")
	}
	return
}

func outcomeConstraint(err error) error {
	var pg *pgconn.PgError
	if errors.As(err, &pg) {
		switch pg.Code {
		case "23505":
			return core.Problem(http.StatusConflict, "outcome_already_recorded")
		case "23503", "23514":
			return core.Problem(http.StatusUnprocessableEntity, "outcome_evidence_mismatch")
		}
	}
	return err
}

package outcomes

import (
	"database/sql"
	"errors"
	"net/http"
	"strings"
	"time"

	"github.com/nyashahama/casebaton/internal/staff/core"
)

// The finance queue lists what needs finance work, so a reviewer does not have to
// know record IDs: register outcomes and their ledger state, completed moves whose
// former slots still need a disposition, and open finance queries. It returns IDs,
// references and amounts only. Finance has no clinical access. Each item names its case
// by the hospital's waiting-list reference, the administrative key finance reconciles against.

const (
	ManageFinanceQuery   = "manage_finance_query"
	RaiseQueryOperation  = "raise_finance_query"
	AnswerQueryOperation = "answer_finance_query"
)

type registerItem struct {
	CaseID         string     `json:"caseId"`
	CaseRef        string     `json:"caseRef"`
	OperationRef   string     `json:"operationRef"`
	LinkedAt       time.Time  `json:"linkedAt"`
	Collections    int        `json:"collections"`
	Settled        int        `json:"settled"`
	Currency       *string    `json:"currency"`
	CollectedMinor int64      `json:"collectedMinor"`
	LastPostedOn   *time.Time `json:"lastPostedOn"`
	OpenQueries    int        `json:"openQueries"`
}

type slotItem struct {
	MoveID             string    `json:"moveId"`
	CaseID             string    `json:"caseId"`
	CaseRef            string    `json:"caseRef"`
	VerifiedAt         time.Time `json:"verifiedAt"`
	HasOriginSlot      bool      `json:"hasOriginSlot"`
	HasDestinationSlot bool      `json:"hasDestinationSlot"`
	Origin             *string   `json:"origin"`
	Destination        *string   `json:"destination"`
}

type financeQuery struct {
	ID         string     `json:"id"`
	CaseID     string     `json:"caseId"`
	CaseRef    string     `json:"caseRef"`
	Question   string     `json:"question"`
	RaisedBy   string     `json:"raisedBy"`
	RaisedAt   time.Time  `json:"raisedAt"`
	Answer     *string    `json:"answer"`
	AnsweredBy *string    `json:"answeredBy"`
	AnsweredAt *time.Time `json:"answeredAt"`
}

func FinanceQueue(r *http.Request, tx *sql.Tx, a core.Actor) (core.Reply, error) {
	ctx := r.Context()
	canPost, err := core.Allowed(ctx, tx, a, FinancePostingOperation, "any", nil)
	if err != nil {
		return core.Reply{}, err
	}
	canSlots, err := core.HasFacility(ctx, tx, a, SlotDispositionOperation)
	if err != nil {
		return core.Reply{}, err
	}
	canQuery, err := core.HasFacility(ctx, tx, a, ManageFinanceQuery)
	if err != nil {
		return core.Reply{}, err
	}
	if !canPost && !canSlots && !canQuery {
		return core.Reply{}, core.Problem(http.StatusForbidden, "not_permitted")
	}

	register := []registerItem{}
	if canPost {
		// Each case's latest non-voided register entry with its collections. Reversals of collections reduce the collected total.
		rows, err := tx.QueryContext(ctx, `
			SELECT r.case_id,c.waiting_list_ref,e.operation_ref,e.linked_at,
			       fin.collections,fin.settled,fin.currency,fin.collected_minor,fin.last_posted_on,
			       (SELECT count(*) FROM finance_query q WHERE (q.facility_id,q.case_id)=(r.facility_id,r.case_id) AND q.answered_at IS NULL)
			FROM operative_register_entry e
			JOIN LATERAL (
				SELECT rev.facility_id,rev.case_id,rev.disposition
				FROM operative_register_revision rev
				WHERE (rev.facility_id,rev.register_entry_id)=(e.facility_id,e.id)
				ORDER BY rev.revision DESC LIMIT 1
			) r ON true
			JOIN operative_case c ON (c.facility_id,c.id)=(r.facility_id,r.case_id)
			LEFT JOIN LATERAL (
				SELECT count(p.id) FILTER (WHERE p.kind='collection' AND coalesce(b.remaining_minor,p.amount_minor)>0) AS collections,
                       count(p.id) FILTER (WHERE p.kind='collection' AND coalesce(b.remaining_minor,p.amount_minor)>0
                           AND (p.settled_on IS NOT NULL OR fs.id IS NOT NULL)) AS settled,
				       min(p.currency) FILTER (WHERE p.kind='collection') AS currency,
				       coalesce(sum(p.amount_minor) FILTER (WHERE p.kind='collection' OR (p.kind='reversal' AND orig.kind='collection')),0) AS collected_minor,
				       max(p.posted_on)::timestamptz AS last_posted_on
				FROM finance_posting p
                LEFT JOIN finance_reversal_balance b ON (b.facility_id,b.posting_id)=(p.facility_id,p.id)
				LEFT JOIN finance_settlement fs ON (fs.facility_id,fs.posting_id)=(p.facility_id,p.id)
				LEFT JOIN finance_posting orig ON (orig.facility_id,orig.id)=(p.facility_id,p.reverses_posting_id)
				WHERE (p.facility_id,p.case_id)=(r.facility_id,r.case_id)
			) fin ON true
			WHERE e.facility_id=$1 AND r.disposition<>'voided'
			  AND staff_allowed($2,'record_finance_posting','case',r.case_id)
			ORDER BY fin.collections>0, e.linked_at DESC
			LIMIT 200
		`, a.FacilityID, a.StaffID)
		if err != nil {
			return core.Reply{}, err
		}
		defer rows.Close()
		for rows.Next() {
			var item registerItem
			if err := rows.Scan(&item.CaseID, &item.CaseRef, &item.OperationRef, &item.LinkedAt, &item.Collections, &item.Settled,
				&item.Currency, &item.CollectedMinor, &item.LastPostedOn, &item.OpenQueries); err != nil {
				return core.Reply{}, err
			}
			register = append(register, item)
		}
		if err := rows.Err(); err != nil {
			return core.Reply{}, err
		}
	}

	slots := []slotItem{}
	if canSlots {
		// Confirmed moves and the latest disposition recorded for each end.
		rows, err := tx.QueryContext(ctx, `
			SELECT m.id,m.case_id,c.waiting_list_ref,rc.verified_at,
			       coalesce(orig.slot IS NOT NULL, false),
			       coalesce(dest.slot IS NOT NULL, false),
			       (SELECT d.disposition FROM slot_disposition d WHERE (d.facility_id,d.move_id,d.endpoint_kind)=(m.facility_id,m.id,'origin') ORDER BY d.revision DESC LIMIT 1),
			       (SELECT d.disposition FROM slot_disposition d WHERE (d.facility_id,d.move_id,d.endpoint_kind)=(m.facility_id,m.id,'destination') ORDER BY d.revision DESC LIMIT 1)
			FROM booking_move m
			JOIN offer o ON (o.facility_id,o.id)=(m.facility_id,m.offer_id)
			JOIN operative_case c ON (c.facility_id,c.id)=(m.facility_id,m.case_id)
			LEFT JOIN booking_endpoint orig ON (orig.facility_id,orig.id)=(o.facility_id,o.origin_endpoint_id)
			LEFT JOIN booking_endpoint dest ON (dest.facility_id,dest.id)=(o.facility_id,o.destination_endpoint_id)
			JOIN LATERAL (
				SELECT verified_at FROM move_reconciliation x
				WHERE (x.facility_id,x.move_id)=(m.facility_id,m.id) AND x.outcome='confirmed'
				ORDER BY verified_at DESC LIMIT 1
			) rc ON true
			WHERE m.facility_id=$1 AND staff_allowed($2,'view_case','case',m.case_id)
			ORDER BY rc.verified_at DESC LIMIT 200
		`, a.FacilityID, a.StaffID)
		if err != nil {
			return core.Reply{}, err
		}
		defer rows.Close()
		for rows.Next() {
			var item slotItem
			if err := rows.Scan(&item.MoveID, &item.CaseID, &item.CaseRef, &item.VerifiedAt, &item.HasOriginSlot, &item.HasDestinationSlot, &item.Origin, &item.Destination); err != nil {
				return core.Reply{}, err
			}
			slots = append(slots, item)
		}
		if err := rows.Err(); err != nil {
			return core.Reply{}, err
		}
	}

	queries := []financeQuery{}
	if canQuery {
		rows, err := tx.QueryContext(ctx, `
			SELECT q.id,q.case_id,c.waiting_list_ref,q.question,`+core.DisplayNameSQL("rb")+`,q.raised_at,q.answer,
			       (SELECT `+core.DisplayNameSQL("ab")+` FROM staff ab WHERE (ab.facility_id,ab.id)=(q.facility_id,q.answered_by)),q.answered_at
			FROM finance_query q JOIN staff rb ON (rb.facility_id,rb.id)=(q.facility_id,q.raised_by)
			JOIN operative_case c ON (c.facility_id,c.id)=(q.facility_id,q.case_id)
			WHERE q.facility_id=$1 AND (q.answered_at IS NULL OR q.answered_at>statement_timestamp()-interval '14 days')
			ORDER BY q.answered_at IS NOT NULL, q.raised_at DESC LIMIT 200
		`, a.FacilityID)
		if err != nil {
			return core.Reply{}, err
		}
		defer rows.Close()
		for rows.Next() {
			var q financeQuery
			if err := rows.Scan(&q.ID, &q.CaseID, &q.CaseRef, &q.Question, &q.RaisedBy, &q.RaisedAt, &q.Answer, &q.AnsweredBy, &q.AnsweredAt); err != nil {
				return core.Reply{}, err
			}
			queries = append(queries, q)
		}
		if err := rows.Err(); err != nil {
			return core.Reply{}, err
		}
	}
	if err := core.AuditAccess(r, tx, a, "finance_queue", "allowed"); err != nil {
		return core.Reply{}, err
	}
	return core.Reply{Body: map[string]any{"register": register, "slots": slots, "queries": queries,
		"canPost": canPost, "canRecordSlots": canSlots, "canQuery": canQuery}}, nil
}

type queryInput struct {
	CaseID   string `json:"caseId"`
	Question string `json:"question"`
}

func RaiseFinanceQuery(r *http.Request, tx *sql.Tx, a core.Actor) (core.Reply, error) {
	var input queryInput
	if err := core.ReadCommandBody(r, &input); err != nil {
		return core.Reply{}, err
	}
	input.CaseID = strings.ToLower(input.CaseID)
	input.Question = strings.TrimSpace(input.Question)
	if !core.UUIDPattern.MatchString(input.CaseID) || input.Question == "" || len(input.Question) > 1000 {
		return core.Reply{}, core.Problem(http.StatusUnprocessableEntity, "invalid_query")
	}
	return core.RunCommandWithGrant(r, tx, a, RaiseQueryOperation, ManageFinanceQuery, "finance_query", input, func() (core.CommandResult, error) {
		var id string
		err := tx.QueryRowContext(r.Context(), `
			INSERT INTO finance_query (facility_id,case_id,question,raised_by)
			SELECT facility_id,id,$3,$4 FROM operative_case WHERE (facility_id,id)=($1,$2)
			RETURNING id
		`, a.FacilityID, input.CaseID, input.Question, a.StaffID).Scan(&id)
		if errors.Is(err, sql.ErrNoRows) {
			return core.CommandResult{}, core.Problem(http.StatusNotFound, "not_found")
		}
		if err != nil {
			return core.CommandResult{}, err
		}
		return core.CommandResult{Target: id, Body: map[string]any{"queryId": id, "caseId": input.CaseID, "state": "open"}}, nil
	})
}

type answerInput struct {
	Answer string `json:"answer"`
}

func AnswerFinanceQuery(r *http.Request, tx *sql.Tx, a core.Actor) (core.Reply, error) {
	id := strings.ToLower(r.PathValue("query"))
	if !core.UUIDPattern.MatchString(id) {
		return core.Reply{}, core.Problem(http.StatusNotFound, "not_found")
	}
	var input answerInput
	if err := core.ReadCommandBody(r, &input); err != nil {
		return core.Reply{}, err
	}
	input.Answer = strings.TrimSpace(input.Answer)
	if input.Answer == "" || len(input.Answer) > 1000 {
		return core.Reply{}, core.Problem(http.StatusUnprocessableEntity, "invalid_answer")
	}
	intent := struct {
		ID     string
		Answer string
	}{id, input.Answer}
	return core.RunCommandWithGrant(r, tx, a, AnswerQueryOperation, ManageFinanceQuery, "finance_query", intent, func() (core.CommandResult, error) {
		result, err := tx.ExecContext(r.Context(), `
			UPDATE finance_query SET answer=$3,answered_by=$4,answered_at=clock_timestamp()
			WHERE (facility_id,id)=($1,$2) AND answered_at IS NULL
		`, a.FacilityID, id, input.Answer, a.StaffID)
		if err != nil {
			return core.CommandResult{}, err
		}
		if n, _ := result.RowsAffected(); n != 1 {
			return core.CommandResult{}, core.Problem(http.StatusConflict, "query_closed")
		}
		return core.CommandResult{Target: id, Body: map[string]any{"queryId": id, "state": "answered"}}, nil
	})
}

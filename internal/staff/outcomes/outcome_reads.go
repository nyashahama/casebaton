package outcomes

import (
	"database/sql"
	"encoding/json"
	"net/http"
	"strconv"
	"strings"

	"github.com/nyashahama/casebaton/internal/staff/core"
	"github.com/nyashahama/casebaton/internal/staff/offers"
)

func GetCaseOutcomes(r *http.Request, tx *sql.Tx, a core.Actor) (core.Reply, error) {
	ctx := r.Context()
	caseID := strings.ToLower(r.PathValue("case"))
	if !core.UUIDPattern.MatchString(caseID) {
		return core.Reply{}, core.Problem(http.StatusNotFound, "not_found")
	}
	if err := core.HoldCaseAccess(ctx, tx, a, "view_case", caseID); err != nil {
		return core.Reply{}, err
	}
	canReviewRegister, err := core.Allowed(ctx, tx, a, RegisterOutcomeOperation, "case", caseID)
	if err != nil {
		return core.Reply{}, err
	}
	canReviewFinance, err := core.Allowed(ctx, tx, a, FinancePostingOperation, "case", caseID)
	if err != nil {
		return core.Reply{}, err
	}
	if !canReviewRegister && !canReviewFinance {
		return core.Reply{}, core.Problem(http.StatusForbidden, "not_permitted")
	}
	var version int64
	err = tx.QueryRowContext(ctx, "SELECT version FROM operative_case WHERE (facility_id,id)=($1,$2)", a.FacilityID, caseID).Scan(&version)
	if err != nil {
		return core.Reply{}, err
	}
	body := map[string]any{"caseId": caseID, "caseVersion": version}
	if canReviewRegister {
		var rows json.RawMessage
		// A reviewed correction can relink an entry. Only its current case can see the current revision.
		err = tx.QueryRowContext(ctx, `
			SELECT coalesce(jsonb_agg(jsonb_build_object('registerEntryId',r.register_entry_id,'registerRevisionId',r.id,
			    'revision',r.revision,'epochId',e.epoch_id,'operationRef',e.operation_ref,
			    'sourceObservationId',r.source_observation_id,'sessionId',r.session_id,'bookingId',r.booking_id,'moveId',r.move_id,
			    'procedureCode',r.procedure_code,'side',r.side,'happenedAt',r.happened_at,'disposition',r.disposition)
			    ORDER BY r.happened_at,r.id),'[]'::jsonb)
			FROM operative_register_revision r
			JOIN operative_register_entry e ON (e.facility_id,e.id)=(r.facility_id,r.register_entry_id)
			WHERE (r.facility_id,r.case_id)=($1,$2) AND NOT EXISTS (
				SELECT FROM operative_register_revision later
				WHERE (later.facility_id,later.register_entry_id)=(r.facility_id,r.register_entry_id) AND later.revision>r.revision
			)
		`, a.FacilityID, caseID).Scan(&rows)
		if err != nil {
			return core.Reply{}, err
		}
		body["register"] = rows
		var moves json.RawMessage
		err = tx.QueryRowContext(ctx, `
			SELECT coalesce(jsonb_agg(jsonb_build_object('moveId',m.id,'sessionId',s.id,'sessionRef',s.session_ref,
			    'startsAt',lower(s.slot),'confirmedAt',r.verified_at) ORDER BY lower(s.slot),r.verified_at,m.id),'[]'::jsonb)
			FROM booking_move m
			JOIN move_reconciliation r ON (r.facility_id,r.id)=(m.facility_id,m.reconciliation_id)
			JOIN booking_endpoint e ON (e.facility_id,e.id)=(r.facility_id,r.destination_endpoint_id)
			JOIN theatre_session s ON (s.facility_id,s.id)=(e.facility_id,e.session_id)
			WHERE (m.facility_id,m.case_id)=($1,$2) AND m.state='confirmed'
		`, a.FacilityID, caseID).Scan(&moves)
		if err != nil {
			return core.Reply{}, err
		}
		body["confirmedMoves"] = moves
	}
	if canReviewFinance {
		var rows json.RawMessage
		err = tx.QueryRowContext(ctx, `
			SELECT coalesce(jsonb_agg(jsonb_build_object('postingId',p.id,'postingRef',p.posting_ref,'kind',p.kind,
			    'currency',p.currency,'amountMinor',p.amount_minor,'postedOn',p.posted_on,'settledOn',coalesce(s.settled_on,p.settled_on),
			    'reversesPostingId',p.reverses_posting_id,'sourceObservationId',p.source_observation_id,
			    'settlementId',s.id,'settlementSourceObservationId',s.source_observation_id)
			    ORDER BY p.posted_on,p.recorded_at,p.id),'[]'::jsonb)
			FROM finance_posting p LEFT JOIN finance_settlement s ON (s.facility_id,s.posting_id)=(p.facility_id,p.id)
			WHERE (p.facility_id,p.case_id)=($1,$2)
		`, a.FacilityID, caseID).Scan(&rows)
		if err != nil {
			return core.Reply{}, err
		}
		body["finance"] = rows
	}
	if err := core.AuditAccess(r, tx, a, "case", "allowed"); err != nil {
		return core.Reply{}, err
	}
	return core.Reply{Header: http.Header{"ETag": {strconv.Quote(strconv.FormatInt(version, 10))}}, Body: body}, nil
}

func GetSlotDispositions(r *http.Request, tx *sql.Tx, a core.Actor) (core.Reply, error) {
	ctx := r.Context()
	if err := core.RequireFacilityCommand(r, tx, a, SlotDispositionOperation); err != nil {
		return core.Reply{}, err
	}
	m, err := offers.ReadMove(ctx, tx, a, strings.ToLower(r.PathValue("move")), false)
	if err != nil {
		return core.Reply{}, err
	}
	if err := core.HoldCaseAccess(ctx, tx, a, "view_case", m.CaseID); err != nil {
		return core.Reply{}, err
	}
	var rows json.RawMessage
	err = tx.QueryRowContext(ctx, `
		SELECT coalesce(jsonb_agg(jsonb_build_object('slotRevisionId',d.id,'endpointKind',d.endpoint_kind,
		    'revision',d.revision,'disposition',d.disposition,'sourceObservationId',d.source_observation_id,
		    'successorOpeningId',d.successor_opening_id,'registerRevisionId',d.register_revision_id)
		    ORDER BY d.endpoint_kind),'[]'::jsonb)
		FROM slot_disposition d
		WHERE (d.facility_id,d.move_id)=($1,$2) AND NOT EXISTS (
			SELECT FROM slot_disposition later
			WHERE (later.facility_id,later.move_id,later.endpoint_kind)=(d.facility_id,d.move_id,d.endpoint_kind)
			  AND later.revision>d.revision
		)
	`, a.FacilityID, m.ID).Scan(&rows)
	if err != nil {
		return core.Reply{}, err
	}
	// Offer the former slot and the records an outcome can cite, so nobody types record IDs.
	// The database still checks each choice when the outcome is saved.
	readChoices := func(kind string) (bool, json.RawMessage, error) {
		var slot bool
		var choices json.RawMessage
		err := tx.QueryRowContext(ctx, `
		WITH endpoint AS (
			SELECT e.* FROM booking_move m JOIN offer o ON (o.facility_id,o.id)=(m.facility_id,m.offer_id)
			JOIN booking_endpoint e ON (e.facility_id,e.id)=(o.facility_id,CASE WHEN $3='origin' THEN o.origin_endpoint_id ELSE o.destination_endpoint_id END)
			WHERE (m.facility_id,m.id)=($1,$2)
		)
		SELECT EXISTS(SELECT FROM endpoint WHERE slot IS NOT NULL),jsonb_build_object(
		    'formerSlot',(SELECT jsonb_strip_nulls(jsonb_build_object('sessionRef',s.session_ref,'start',lower(f.slot),'end',upper(f.slot),
		        'waitingListRef',f.waiting_list_ref)) FROM endpoint f LEFT JOIN theatre_session s ON (s.facility_id,s.id)=(f.facility_id,f.session_id)),
		    'openings',coalesce((SELECT jsonb_agg(jsonb_build_object('openingId',n.id,'state',n.state,'approvedAt',n.approved_at) ORDER BY n.approved_at DESC)
		        FROM endpoint f JOIN booking_endpoint e ON e.facility_id=f.facility_id AND same_endpoint_scope(f,e)
		        JOIN opening n ON (n.facility_id,n.destination_endpoint_id)=(e.facility_id,e.id)),'[]'::jsonb),
		    'completions',coalesce((SELECT jsonb_agg(jsonb_build_object('registerRevisionId',r.id,'happenedAt',r.happened_at) ORDER BY r.happened_at)
		        FROM endpoint f JOIN operative_register_revision r ON (r.facility_id,r.session_id)=(f.facility_id,f.session_id)
		        WHERE r.disposition='completed' AND f.slot @> r.happened_at),'[]'::jsonb))
	`, a.FacilityID, m.ID, kind).Scan(&slot, &choices)
		return slot, choices, err
	}
	hasOrigin, choices, err := readChoices("origin")
	if err != nil {
		return core.Reply{}, err
	}
	hasDestination, destinationChoices, err := readChoices("destination")
	if err != nil {
		return core.Reply{}, err
	}
	if err := core.AuditAccess(r, tx, a, "booking_move", "allowed"); err != nil {
		return core.Reply{}, err
	}
	return core.Reply{Header: http.Header{"ETag": {strconv.Quote(strconv.FormatInt(m.Version, 10))}},
		Body: map[string]any{"moveId": m.ID, "version": m.Version, "items": rows, "choices": choices, "hasOriginSlot": hasOrigin, "hasDestinationSlot": hasDestination, "destinationChoices": destinationChoices}}, nil
}

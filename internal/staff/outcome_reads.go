package staff

import (
	"database/sql"
	"encoding/json"
	"net/http"
	"strconv"
	"strings"
)

func getCaseOutcomes(r *http.Request, tx *sql.Tx, a Actor) (Reply, error) {
	ctx := r.Context()
	caseID := strings.ToLower(r.PathValue("case"))
	if !uuidPattern.MatchString(caseID) {
		return Reply{}, problem(http.StatusNotFound, "not_found")
	}
	if err := holdCaseAccess(ctx, tx, a, "view_case", caseID); err != nil {
		return Reply{}, err
	}
	canReviewRegister, err := allowed(ctx, tx, a, registerOutcomeOperation, "case", caseID)
	if err != nil {
		return Reply{}, err
	}
	canReviewFinance, err := allowed(ctx, tx, a, financePostingOperation, "case", caseID)
	if err != nil {
		return Reply{}, err
	}
	if !canReviewRegister && !canReviewFinance {
		return Reply{}, problem(http.StatusForbidden, "not_permitted")
	}
	var version int64
	err = tx.QueryRowContext(ctx, "SELECT version FROM operative_case WHERE (facility_id,id)=($1,$2)", a.FacilityID, caseID).Scan(&version)
	if err != nil {
		return Reply{}, err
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
			return Reply{}, err
		}
		body["register"] = rows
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
			return Reply{}, err
		}
		body["finance"] = rows
	}
	if err := auditAccess(r, tx, a, "case", "allowed"); err != nil {
		return Reply{}, err
	}
	return Reply{Header: http.Header{"ETag": {strconv.Quote(strconv.FormatInt(version, 10))}}, Body: body}, nil
}

func getSlotDispositions(r *http.Request, tx *sql.Tx, a Actor) (Reply, error) {
	ctx := r.Context()
	if err := requireFacilityCommand(r, tx, a, slotDispositionOperation); err != nil {
		return Reply{}, err
	}
	m, err := readMove(ctx, tx, a, strings.ToLower(r.PathValue("move")), false)
	if err != nil {
		return Reply{}, err
	}
	if err := holdCaseAccess(ctx, tx, a, "view_case", m.CaseID); err != nil {
		return Reply{}, err
	}
	var hasOriginSlot, hasDestSlot bool
	err = tx.QueryRowContext(ctx, `
		SELECT coalesce(orig.slot IS NOT NULL, false), coalesce(dest.slot IS NOT NULL, false)
		FROM offer o
		LEFT JOIN booking_endpoint orig ON (orig.facility_id,orig.id)=(o.facility_id,o.origin_endpoint_id)
		LEFT JOIN booking_endpoint dest ON (dest.facility_id,dest.id)=(o.facility_id,o.destination_endpoint_id)
		WHERE (o.facility_id,o.id)=($1,$2)
	`, a.FacilityID, m.OfferID).Scan(&hasOriginSlot, &hasDestSlot)
	if err != nil {
		return Reply{}, err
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
		return Reply{}, err
	}
	if err := auditAccess(r, tx, a, "booking_move", "allowed"); err != nil {
		return Reply{}, err
	}
	return Reply{Header: http.Header{"ETag": {strconv.Quote(strconv.FormatInt(m.Version, 10))}},
		Body: map[string]any{
			"moveId": m.ID, "version": m.Version,
			"hasOriginSlot": hasOriginSlot, "hasDestinationSlot": hasDestSlot,
			"items": rows,
		}}, nil
}

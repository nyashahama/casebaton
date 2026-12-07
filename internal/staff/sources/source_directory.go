package sources

import (
	"database/sql"
	"encoding/json"
	"net/http"
	"time"

	"github.com/nyashahama/casebaton/internal/staff/core"
)

func SourceDirectory(r *http.Request, tx *sql.Tx, a core.Actor) (core.Reply, error) {
	query := r.URL.Query()
	var from, through *string
	if query.Has("from") || query.Has("through") {
		start, end := query.Get("from"), query.Get("through")
		first, firstErr := time.Parse(time.DateOnly, start)
		last, lastErr := time.Parse(time.DateOnly, end)
		if firstErr != nil || lastErr != nil || first.Year() < 1 || last.Before(first) || last.Sub(first) > 365*24*time.Hour {
			return core.Reply{}, core.Problem(http.StatusBadRequest, "invalid_session_window")
		}
		from, through = &start, &end
	}
	var items json.RawMessage
	// A source and its sessions are visible only when one of the staff member's duties needs them.
	err := tx.QueryRowContext(r.Context(), `
		WITH access AS MATERIALIZED (
			SELECT s.id,s.namespace,f.timezone,
			       (staff_allowed($2,'import_list','source',s.id)
			        OR staff_allowed($2,'record_outcome_observation','source',s.id)
			        OR staff_allowed($2,'manage_report_cohort','facility',s.facility_id)
			        OR (staff_allowed($2,'review_source_identity','source',s.id) AND source_reviewer_allowed(s.id,$2))) AS view_sessions,
			       (staff_allowed($2,$5,'source',s.id)
			        OR (staff_allowed($2,$6,'source',s.id) AND staff_allowed($2,'view_case','facility',s.facility_id))
			        OR staff_allowed($2,$7,'source',s.id)
			        OR staff_allowed($2,$8,'source',s.id)) AS intake
			FROM source_system s JOIN facility f ON f.id=s.facility_id WHERE s.facility_id=$1
		)
		SELECT coalesce(jsonb_agg(jsonb_build_object('sourceId',s.id,'sourceRef',s.namespace,
		    'activeEpochId',ep.id,'activeEpochKey',ep.epoch_key,'sessions',d.items) ORDER BY s.namespace,s.id),'[]'::jsonb)
		FROM access s
		LEFT JOIN source_epoch ep ON (ep.facility_id,ep.source_id)=($1,s.id) AND ep.active
		CROSS JOIN LATERAL (
			SELECT coalesce(jsonb_agg(jsonb_build_object('sessionId',t.id,'sessionRef',t.session_ref,
			    'startsAt',lower(t.slot),'endsAt',upper(t.slot),'roomRef',room.source_ref,'providerRef',provider.source_ref)
			    ORDER BY lower(t.slot),t.id),'[]'::jsonb) AS items
			FROM theatre_session t
			JOIN facility_resource room ON (room.facility_id,room.id)=(t.facility_id,t.room_id)
			LEFT JOIN facility_resource provider ON (provider.facility_id,provider.id)=(t.facility_id,t.surgeon_id)
			WHERE s.view_sessions AND (t.facility_id,t.source_id)=($1,s.id)
			  AND lower(t.slot)>=(coalesce($3::date,(statement_timestamp() AT TIME ZONE s.timezone)::date-14)::timestamp AT TIME ZONE s.timezone)
			  AND lower(t.slot)<((coalesce($4::date,(statement_timestamp() AT TIME ZONE s.timezone)::date+60)+1)::timestamp AT TIME ZONE s.timezone)
		) d
		WHERE s.view_sessions OR s.intake
	`, a.FacilityID, a.StaffID, from, through, RegisterIntakeSessionOperation, RegisterIntakeCaseOperation,
		RecordWaitingObservationOperation, RegisterBookingIdentityOperation).Scan(&items)
	if err != nil {
		return core.Reply{}, err
	}
	if err := core.AuditAccess(r, tx, a, "source_directory", "allowed"); err != nil {
		return core.Reply{}, err
	}
	return core.Reply{Body: map[string]any{"items": items}}, nil
}

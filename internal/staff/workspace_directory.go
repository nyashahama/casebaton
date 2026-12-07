package staff

import (
	"database/sql"
	"net/http"
	"time"
)

type workspaceCase struct {
	ID            string     `json:"id"`
	Label         string     `json:"label"`
	Procedure     string     `json:"procedure"`
	Side          string     `json:"side"`
	Practice      string     `json:"practice"`
	Priority      string     `json:"priority"`
	WaitingSince  time.Time  `json:"waitingSince"`
	Version       int64      `json:"version"`
	Plan          *string    `json:"plan"`
	BookingID     *string    `json:"bookingId"`
	SessionID     *string    `json:"sessionId"`
	SessionRef    *string    `json:"sessionRef"`
	Room          *string    `json:"room"`
	Provider      *string    `json:"provider"`
	SessionStart  *time.Time `json:"sessionStart"`
	SessionEnd    *time.Time `json:"sessionEnd"`
	StartsAt      *time.Time `json:"startsAt"`
	EndsAt        *time.Time `json:"endsAt"`
	ObservedAt    *time.Time `json:"observedAt"`
	Revision      *int64     `json:"revision"`
	FundingStatus *string    `json:"fundingStatus"`
}

type workspaceReleasedBooking struct {
	BookingID            string    `json:"bookingId"`
	CaseID               string    `json:"caseId"`
	CaseLabel            string    `json:"caseLabel"`
	Procedure            string    `json:"procedure"`
	Side                 string    `json:"side"`
	Disposition          string    `json:"disposition"`
	SessionID            string    `json:"sessionId"`
	SessionRef           string    `json:"sessionRef"`
	Room                 string    `json:"room"`
	Provider             *string   `json:"provider"`
	StartsAt             time.Time `json:"startsAt"`
	EndsAt               time.Time `json:"endsAt"`
	ObservedAt           time.Time `json:"observedAt"`
	BookingObservationID string    `json:"bookingObservationId"`
	FollowUpTaskID       *string   `json:"followUpTaskId"`
	HasOpening           bool      `json:"hasOpening"`
}

// Return only cases visible to this actor and their current booked list rows.
func workspaceDirectory(r *http.Request, tx *sql.Tx, a Actor) (Reply, error) {
	cursor := r.URL.Query().Get("after")
	if cursor != "" && !uuidPattern.MatchString(cursor) {
		return Reply{}, problem(400, "invalid_cursor")
	}
	rows, err := tx.QueryContext(r.Context(), `
		SELECT c.id,c.waiting_list_ref,c.procedure_code,c.side,p.reference,c.priority,c.waiting_since,c.version,c.plan_ref,
		       current_booking.id,s.id,s.session_ref,room.source_ref,provider.source_ref,lower(s.slot),upper(s.slot),
		       current_booking.starts_at,current_booking.ends_at,current_booking.observed_at,i.revision,fw.funding_status
		FROM operative_case c
		JOIN practice p ON (p.facility_id,p.id)=(c.facility_id,c.practice_id)
		LEFT JOIN LATERAL (
			SELECT b.id,o.session_id,o.surgeon_id,lower(o.slot) AS starts_at,upper(o.slot) AS ends_at,ob.observed_at
			FROM booking b JOIN booking_observation o ON (o.facility_id,o.id)=(b.facility_id,b.current_observation_id)
			JOIN source_observation ob ON (ob.facility_id,ob.id)=(o.facility_id,o.source_observation_id)
			WHERE (b.facility_id,b.case_id)=(c.facility_id,c.id) AND o.disposition='booked'
			ORDER BY (lower(o.slot)>=statement_timestamp()) DESC,lower(o.slot),b.id LIMIT 1
		) current_booking ON true
		LEFT JOIN theatre_session s ON (s.facility_id,s.id)=(c.facility_id,current_booking.session_id)
		LEFT JOIN roster_import i ON (i.facility_id,i.id)=(s.facility_id,s.published_import_id)
		LEFT JOIN facility_resource room ON (room.facility_id,room.id)=(s.facility_id,s.room_id)
		LEFT JOIN facility_resource provider ON (provider.facility_id,provider.id)=(c.facility_id,current_booking.surgeon_id)
		LEFT JOIN funding_worklist fw ON (fw.facility_id,fw.case_id,fw.booking_id)=(c.facility_id,c.id,current_booking.id)
		WHERE c.facility_id=$1 AND (nullif($3,'') IS NULL OR c.id>NULLIF($3,'')::uuid)
		  AND staff_allowed($2,'view_case','case',c.id)
		ORDER BY c.id LIMIT 101`, a.FacilityID, a.StaffID, cursor)
	if err != nil {
		return Reply{}, err
	}
	defer rows.Close()
	items := []workspaceCase{}
	for rows.Next() {
		var item workspaceCase
		if err := rows.Scan(&item.ID, &item.Label, &item.Procedure, &item.Side, &item.Practice, &item.Priority, &item.WaitingSince, &item.Version, &item.Plan,
			&item.BookingID, &item.SessionID, &item.SessionRef, &item.Room, &item.Provider, &item.SessionStart, &item.SessionEnd,
			&item.StartsAt, &item.EndsAt, &item.ObservedAt, &item.Revision, &item.FundingStatus); err != nil {
			return Reply{}, err
		}
		items = append(items, item)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return Reply{}, err
	}
	next := ""
	if len(items) > 100 {
		items = items[:100]
		next = items[99].ID
	}
	released := []workspaceReleasedBooking{}
	if cursor == "" {
		relRows, err := tx.QueryContext(r.Context(), `
			SELECT b.id,c.id,c.waiting_list_ref,c.procedure_code,c.side,o.disposition,
			       s.id,s.session_ref,room.source_ref,provider.source_ref,
			       lower(o.slot),upper(o.slot),obs.observed_at,o.id,ft.id,
			       EXISTS (
			           SELECT FROM booking_endpoint e
			           JOIN capacity_release cr ON (cr.facility_id,cr.displaced_endpoint_id)=(e.facility_id,e.id)
			           JOIN opening op ON (op.facility_id,op.release_id)=(cr.facility_id,cr.id)
			           WHERE (e.facility_id,e.booking_observation_id)=(o.facility_id,o.id)
			             AND op.state IN ('staffed','filled')
			       )
			FROM booking b
			JOIN booking_observation o ON (o.facility_id,o.id)=(b.facility_id,b.current_observation_id)
			JOIN source_observation obs ON (obs.facility_id,obs.id)=(o.facility_id,o.source_observation_id)
			JOIN operative_case c ON (c.facility_id,c.id)=(b.facility_id,b.case_id)
			JOIN theatre_session s ON (s.facility_id,s.id)=(o.facility_id,o.session_id)
			JOIN facility_resource room ON (room.facility_id,room.id)=(s.facility_id,s.room_id)
			LEFT JOIN facility_resource provider ON (provider.facility_id,provider.id)=(o.facility_id,o.surgeon_id)
			LEFT JOIN LATERAL (
				SELECT id FROM work_task
				WHERE (facility_id,booking_id)=(b.facility_id,b.id) AND context_kind='booking'
				  AND requirement_kind IN ('displacement_follow_up','patient_follow_up')
				ORDER BY requirement_kind LIMIT 1
			) ft ON true
			WHERE b.facility_id=$1 AND o.disposition IN ('cancelled','deferred')
			  AND staff_allowed($2,'view_case','case',c.id)
			ORDER BY obs.observed_at DESC,lower(o.slot),b.id LIMIT 100
		`, a.FacilityID, a.StaffID)
		if err != nil {
			return Reply{}, err
		}
		defer relRows.Close()
		for relRows.Next() {
			var rel workspaceReleasedBooking
			if err := relRows.Scan(&rel.BookingID, &rel.CaseID, &rel.CaseLabel, &rel.Procedure, &rel.Side, &rel.Disposition,
				&rel.SessionID, &rel.SessionRef, &rel.Room, &rel.Provider,
				&rel.StartsAt, &rel.EndsAt, &rel.ObservedAt, &rel.BookingObservationID, &rel.FollowUpTaskID, &rel.HasOpening); err != nil {
				return Reply{}, err
			}
			released = append(released, rel)
		}
		relRows.Close()
		if err := relRows.Err(); err != nil {
			return Reply{}, err
		}
	}
	if err := auditAccess(r, tx, a, "workspace_directory", "allowed"); err != nil {
		return Reply{}, err
	}
	return Reply{Body: map[string]any{"cases": items, "releasedBookings": released, "nextCursor": next}}, nil
}

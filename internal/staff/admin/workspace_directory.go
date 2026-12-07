package admin

import (
	"database/sql"
	"net/http"
	"time"

	"github.com/nyashahama/casebaton/internal/staff/core"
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
func WorkspaceDirectory(r *http.Request, tx *sql.Tx, a core.Actor) (core.Reply, error) {
	cursor := r.URL.Query().Get("after")
	if cursor != "" && !core.UUIDPattern.MatchString(cursor) {
		return core.Reply{}, core.Problem(400, "invalid_cursor")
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
		return core.Reply{}, err
	}
	defer rows.Close()
	items := []workspaceCase{}
	for rows.Next() {
		var item workspaceCase
		if err := rows.Scan(&item.ID, &item.Label, &item.Procedure, &item.Side, &item.Practice, &item.Priority, &item.WaitingSince, &item.Version, &item.Plan,
			&item.BookingID, &item.SessionID, &item.SessionRef, &item.Room, &item.Provider, &item.SessionStart, &item.SessionEnd,
			&item.StartsAt, &item.EndsAt, &item.ObservedAt, &item.Revision, &item.FundingStatus); err != nil {
			return core.Reply{}, err
		}
		items = append(items, item)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return core.Reply{}, err
	}
	next := ""
	if len(items) > 100 {
		items = items[:100]
		next = items[99].ID
	}
	if err := core.AuditAccess(r, tx, a, "workspace_directory", "allowed"); err != nil {
		return core.Reply{}, err
	}
	return core.Reply{Body: map[string]any{"cases": items, "nextCursor": next}}, nil
}

package cases

import (
	"database/sql"
	"errors"
	"net/http"
	"strings"
	"time"

	"github.com/nyashahama/casebaton/internal/staff/core"
)

const ReleaseFollowUpOperation = "record_release_follow_up"

type ReleasedBooking struct {
	BookingID, ObservationID, CaseID, SessionID string
	Disposition, EpochID                        string
}

// Staff can check which hospital observation they are about to use.
func ReleaseFollowUpDetail(r *http.Request, tx *sql.Tx, a core.Actor) (core.Reply, error) {
	if err := core.RequireFacilityCommand(r, tx, a, ReleaseFollowUpOperation); err != nil {
		return core.Reply{}, err
	}
	id := strings.ToLower(r.PathValue("booking"))
	if !core.UUIDPattern.MatchString(id) {
		return core.Reply{}, core.Problem(http.StatusNotFound, "not_found")
	}
	var observationID, disposition, sessionID string
	var observedAt, startsAt, endsAt time.Time
	var taskID *string
	err := tx.QueryRowContext(r.Context(), `
		SELECT o.id,o.disposition,o.session_id,obs.observed_at,lower(o.slot),upper(o.slot),t.id
		FROM booking b
		JOIN booking_observation o ON (o.facility_id,o.id)=(b.facility_id,b.current_observation_id)
		JOIN source_observation obs ON (obs.facility_id,obs.id)=(o.facility_id,o.source_observation_id)
		LEFT JOIN LATERAL (
			SELECT id FROM work_task
			WHERE (facility_id,booking_id)=(b.facility_id,b.id) AND context_kind='booking'
			  AND requirement_kind IN ('displacement_follow_up','patient_follow_up')
			ORDER BY requirement_kind LIMIT 1
		) t ON true
		WHERE (b.facility_id,b.id)=($1,$2)
	`, a.FacilityID, id).Scan(&observationID, &disposition, &sessionID, &observedAt, &startsAt, &endsAt, &taskID)
	if errors.Is(err, sql.ErrNoRows) {
		return core.Reply{}, core.Problem(http.StatusNotFound, "not_found")
	}
	if err != nil {
		return core.Reply{}, err
	}
	if err := core.AuditAccess(r, tx, a, "booking", "allowed"); err != nil {
		return core.Reply{}, err
	}
	return core.Reply{Body: map[string]any{
		"bookingId": id, "bookingObservationId": observationID, "disposition": disposition, "sessionId": sessionID,
		"observedAt": observedAt, "startsAt": startsAt, "endsAt": endsAt, "followUpTaskId": taskID,
	}}, nil
}

// Follow-up belongs to the patient whose booking was released, even if the room is unavailable.
func RecordReleaseFollowUp(r *http.Request, tx *sql.Tx, a core.Actor) (core.Reply, error) {
	var input struct {
		BookingID     string `json:"-"`
		ObservationID string `json:"bookingObservationId"`
	}
	if err := core.ReadCommandBody(r, &input); err != nil {
		return core.Reply{}, err
	}
	input.BookingID = strings.ToLower(r.PathValue("booking"))
	input.ObservationID = strings.ToLower(input.ObservationID)
	if !core.UUIDPattern.MatchString(input.BookingID) {
		return core.Reply{}, core.Problem(http.StatusNotFound, "not_found")
	}
	if !core.UUIDPattern.MatchString(input.ObservationID) {
		return core.Reply{}, core.Problem(http.StatusBadRequest, "invalid_booking_observation")
	}
	// Include the path in the digest so the same key can't be used on another booking.
	intent := []string{input.BookingID, input.ObservationID}
	return core.RunCommand(r, tx, a, ReleaseFollowUpOperation, "work_task", intent, func() (core.CommandResult, error) {
		booking, err := LockReleasedBooking(r, tx, a, input.BookingID, input.ObservationID)
		if err != nil {
			return core.CommandResult{}, err
		}
		var taskID, ownerID, state string
		err = tx.QueryRowContext(r.Context(), `
			SELECT id,coalesce(owner_staff_id::text,''),state
			FROM ensure_release_follow_up($1,$2,$3,false)
		`, a.FacilityID, booking.ObservationID, a.StaffID).Scan(&taskID, &ownerID, &state)
		if err != nil {
			return core.CommandResult{}, err
		}
		return core.CommandResult{Target: taskID, Body: map[string]any{
			"taskId": taskID, "ownerStaffId": ownerID, "state": state, "bookingId": booking.BookingID,
			"bookingObservationId": booking.ObservationID, "disposition": booking.Disposition,
		}}, nil
	})
}

func LockReleasedBooking(r *http.Request, tx *sql.Tx, a core.Actor, bookingID, observationID string) (ReleasedBooking, error) {
	booking := ReleasedBooking{BookingID: bookingID}
	ctx := r.Context()
	// Take the session lock before locking the booking, in the same order as list publication.
	err := tx.QueryRowContext(ctx, `
		SELECT session_id FROM booking_observation WHERE (facility_id,id,booking_id)=($1,$2,$3)
	`, a.FacilityID, observationID, bookingID).Scan(&booking.SessionID)
	if errors.Is(err, sql.ErrNoRows) {
		return booking, core.Problem(http.StatusNotFound, "not_found")
	}
	if err != nil {
		return booking, err
	}
	if _, err := tx.ExecContext(ctx, "SELECT lock_import_session($1,$2)", a.FacilityID, booking.SessionID); err != nil {
		return booking, err
	}
	var clinicalFactsMatch bool
	var validSource bool
	err = tx.QueryRowContext(ctx, `
		SELECT o.id,o.case_id,o.disposition,
		       obs.epoch_id,
		       (c.procedure_code,c.side)=(o.listed_procedure,o.listed_side),
		       ep.active AND session.source_id=ep.source_id AND s.list_max_age IS NOT NULL
		       AND obs.observed_at<=clock_timestamp() AND obs.observed_at+s.list_max_age>clock_timestamp()
		FROM booking b
		JOIN booking_observation o ON (o.facility_id,o.id)=(b.facility_id,b.current_observation_id)
		JOIN operative_case c ON (c.facility_id,c.id)=(o.facility_id,o.case_id)
		JOIN theatre_session session ON (session.facility_id,session.id)=(o.facility_id,o.session_id)
		JOIN source_observation obs ON (obs.facility_id,obs.id)=(o.facility_id,o.source_observation_id)
		JOIN source_epoch ep ON (ep.facility_id,ep.id)=(obs.facility_id,obs.epoch_id)
		JOIN source_system s ON (s.facility_id,s.id)=(ep.facility_id,ep.source_id)
		WHERE (b.facility_id,b.id)=($1,$2)
		FOR SHARE OF b,c
	`, a.FacilityID, bookingID).Scan(
		&booking.ObservationID, &booking.CaseID, &booking.Disposition, &booking.EpochID,
		&clinicalFactsMatch, &validSource)
	if errors.Is(err, sql.ErrNoRows) {
		return booking, core.Problem(http.StatusPreconditionFailed, "version_changed")
	}
	if err != nil {
		return booking, err
	}
	switch {
	case booking.ObservationID != observationID:
		return booking, core.Problem(http.StatusPreconditionFailed, "version_changed")
	case booking.Disposition != "cancelled" && booking.Disposition != "deferred":
		return booking, core.Problem(http.StatusUnprocessableEntity, "booking_unreleased")
	case !validSource || !clinicalFactsMatch:
		return booking, core.Problem(http.StatusUnprocessableEntity, "release_needs_review")
	}
	return booking, nil
}

// ReleasedBookingRow is one hospital release still waiting for its staffed-time decision.
type ReleasedBookingRow struct {
	BookingID     string    `json:"bookingId"`
	ObservationID string    `json:"bookingObservationId"`
	CaseID        string    `json:"caseId"`
	CaseLabel     string    `json:"caseLabel"`
	Disposition   string    `json:"disposition"`
	SessionRef    string    `json:"sessionRef"`
	StartsAt      time.Time `json:"startsAt"`
	EndsAt        time.Time `json:"endsAt"`
	ObservedAt    time.Time `json:"observedAt"`
	TaskID        *string   `json:"followUpTaskId"`
	TaskState     *string   `json:"followUpState"`
	TaskOwner     *string   `json:"followUpOwnerName"`
	OpeningID     *string   `json:"openingId"`
	OpeningState  *string   `json:"openingState"`
}

// ListReleasedBookings is the manager's release queue: future booked time the hospital list now
// shows as cancelled or deferred, with the released patient's follow-up and any opening made from it.
func ListReleasedBookings(r *http.Request, tx *sql.Tx, a core.Actor) (core.Reply, error) {
	if err := core.RequireFacilityCommand(r, tx, a, ReleaseFollowUpOperation); err != nil {
		return core.Reply{}, err
	}
	limit, at, last, err := core.ReadPage(r)
	if err != nil {
		return core.Reply{}, err
	}
	rows, err := tx.QueryContext(r.Context(), `
		SELECT b.id,o.id,c.id,c.waiting_list_ref,o.disposition,s.session_ref,lower(o.slot),upper(o.slot),obs.observed_at,
		       t.id,CASE WHEN t.id IS NOT NULL THEN effective_task_state(t) END,
		       CASE WHEN t.id IS NOT NULL THEN coalesce(`+core.DisplayNameSQL("owner")+`,initcap(replace(t.owner_role,'_',' '))) END,
		       CASE WHEN staff_allowed($2,'approve_opening','facility',$1) THEN opening.id END,opening.state
		FROM booking b
		JOIN booking_observation o ON (o.facility_id,o.id)=(b.facility_id,b.current_observation_id)
		JOIN operative_case c ON (c.facility_id,c.id)=(b.facility_id,b.case_id)
		JOIN theatre_session s ON (s.facility_id,s.id)=(o.facility_id,o.session_id)
		JOIN source_observation obs ON (obs.facility_id,obs.id)=(o.facility_id,o.source_observation_id)
		LEFT JOIN LATERAL (
			SELECT * FROM work_task t
			WHERE (t.facility_id,t.booking_id)=(b.facility_id,b.id) AND t.context_kind='booking'
			  AND t.requirement_kind IN ('displacement_follow_up','patient_follow_up')
			ORDER BY t.requirement_kind LIMIT 1
		) t ON true
		LEFT JOIN staff owner ON (owner.facility_id,owner.id)=(t.facility_id,t.owner_staff_id)
		LEFT JOIN LATERAL (
			SELECT n.id,n.state FROM capacity_release rel
			JOIN booking_endpoint e ON (e.facility_id,e.id)=(rel.facility_id,rel.endpoint_id)
			JOIN opening n ON (n.facility_id,n.release_id)=(rel.facility_id,rel.id)
			WHERE (e.facility_id,e.session_id)=(o.facility_id,o.session_id) AND e.slot && o.slot
			ORDER BY n.approved_at DESC,n.id DESC LIMIT 1
		) opening ON true
		WHERE b.facility_id=$1 AND o.disposition IN ('cancelled','deferred') AND upper(o.slot)>statement_timestamp()
		  AND staff_allowed($2,'view_case','case',c.id)
		  AND ($3::timestamptz IS NULL OR (lower(o.slot),b.id)>($3,$4::uuid))
        ORDER BY lower(o.slot),b.id LIMIT $5
	`, a.FacilityID, a.StaffID, at, last, limit+1)
	if err != nil {
		return core.Reply{}, err
	}
	defer rows.Close()
	items := []ReleasedBookingRow{}
	for rows.Next() {
		var row ReleasedBookingRow
		if err := rows.Scan(&row.BookingID, &row.ObservationID, &row.CaseID, &row.CaseLabel, &row.Disposition, &row.SessionRef,
			&row.StartsAt, &row.EndsAt, &row.ObservedAt, &row.TaskID, &row.TaskState, &row.TaskOwner, &row.OpeningID, &row.OpeningState); err != nil {
			return core.Reply{}, err
		}
		items = append(items, row)
	}
	if err := rows.Err(); err != nil {
		return core.Reply{}, err
	}
	if err := core.AuditAccess(r, tx, a, "booking", "allowed"); err != nil {
		return core.Reply{}, err
	}
	var next *string
	if len(items) > limit {
		items = items[:limit]
		last := items[limit-1]
		next = core.NextTaskCursor(last.StartsAt, last.BookingID)
	}
	return core.Reply{Body: map[string]any{"items": items, "nextCursor": next}}, nil
}

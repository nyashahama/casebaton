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

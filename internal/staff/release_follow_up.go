package staff

import (
	"database/sql"
	"errors"
	"net/http"
	"strings"
	"time"
)

const releaseFollowUpOperation = "record_release_follow_up"

type releasedBooking struct {
	bookingID, observationID, caseID, sessionID string
	disposition, epochID, ownerID, deputyID     string
}

// Staff can check which hospital observation they are about to use.
func releaseFollowUpDetail(r *http.Request, tx *sql.Tx, a Actor) (Reply, error) {
	if err := requireFacilityCommand(r, tx, a, releaseFollowUpOperation); err != nil {
		return Reply{}, err
	}
	id := strings.ToLower(r.PathValue("booking"))
	if !fundingUUID.MatchString(id) {
		return Reply{}, problem(http.StatusNotFound, "not_found")
	}
	var observationID, disposition, sessionID string
	var observedAt, startsAt, endsAt time.Time
	var taskID *string
	err := tx.QueryRowContext(r.Context(), `
		SELECT o.id,o.disposition,o.session_id,obs.observed_at,lower(o.slot),upper(o.slot),t.id
		FROM booking b
		JOIN booking_observation o ON (o.facility_id,o.id)=(b.facility_id,b.current_observation_id)
		JOIN source_observation obs ON (obs.facility_id,obs.id)=(o.facility_id,o.source_observation_id)
		LEFT JOIN work_task t ON (t.facility_id,t.case_id,t.context_id)=(b.facility_id,b.case_id,b.id)
			AND t.requirement_kind='displacement_follow_up' AND t.context_kind='booking'
		WHERE (b.facility_id,b.id)=($1,$2)
	`, a.FacilityID, id).Scan(&observationID, &disposition, &sessionID, &observedAt, &startsAt, &endsAt, &taskID)
	if errors.Is(err, sql.ErrNoRows) {
		return Reply{}, problem(http.StatusNotFound, "not_found")
	}
	if err != nil {
		return Reply{}, err
	}
	if err := auditAccess(r, tx, a, "booking", "allowed"); err != nil {
		return Reply{}, err
	}
	return Reply{Body: map[string]any{
		"bookingId": id, "bookingObservationId": observationID, "disposition": disposition, "sessionId": sessionID,
		"observedAt": observedAt, "startsAt": startsAt, "endsAt": endsAt, "followUpTaskId": taskID,
	}}, nil
}

// Follow-up belongs to the patient whose booking was released, even if the room is unavailable.
func recordReleaseFollowUp(r *http.Request, tx *sql.Tx, a Actor) (Reply, error) {
	var input struct {
		BookingID     string `json:"-"`
		ObservationID string `json:"bookingObservationId"`
	}
	if err := readCommandBody(r, &input); err != nil {
		return Reply{}, err
	}
	input.BookingID = strings.ToLower(r.PathValue("booking"))
	input.ObservationID = strings.ToLower(input.ObservationID)
	if !fundingUUID.MatchString(input.BookingID) {
		return Reply{}, problem(http.StatusNotFound, "not_found")
	}
	if !fundingUUID.MatchString(input.ObservationID) {
		return Reply{}, problem(http.StatusBadRequest, "invalid_booking_observation")
	}
	// Include the path in the digest so the same key can't be used on another booking.
	intent := []string{input.BookingID, input.ObservationID}
	return runSiteCommand(r, tx, a, releaseFollowUpOperation, "work_task", intent, func() (siteCommandResult, error) {
		booking, err := lockReleasedBooking(r, tx, a, input.BookingID, input.ObservationID)
		if err != nil {
			return siteCommandResult{}, err
		}
		var taskID, ownerID, state string
		err = tx.QueryRowContext(r.Context(), `
			WITH assigned AS (
				INSERT INTO work_task
					(facility_id,case_id,requirement_kind,context_kind,booking_id,owner_staff_id,
					 escalation_owner_id,due_at,changed_by,reason)
				VALUES ($1,$2,'displacement_follow_up','booking',$3,$4,$5,clock_timestamp(),$6,$7)
				ON CONFLICT (facility_id,case_id,requirement_kind,context_kind,context_id) DO NOTHING
				RETURNING id,owner_staff_id,state
			)
			SELECT id,owner_staff_id::text,state FROM assigned
			UNION ALL
			SELECT id,coalesce(owner_staff_id::text,''),state FROM work_task
			WHERE (facility_id,case_id,requirement_kind,context_kind,context_id)=($1,$2,'displacement_follow_up','booking',$3)
			  AND NOT EXISTS (SELECT FROM assigned)
		`, a.FacilityID, booking.caseID, booking.bookingID, booking.ownerID, booking.deputyID, a.StaffID,
			booking.disposition).Scan(&taskID, &ownerID, &state)
		if err != nil {
			return siteCommandResult{}, err
		}
		return siteCommandResult{target: taskID, body: map[string]any{
			"taskId": taskID, "ownerStaffId": ownerID, "state": state, "bookingId": booking.bookingID,
			"bookingObservationId": booking.observationID, "disposition": booking.disposition,
		}}, nil
	})
}

func lockReleasedBooking(r *http.Request, tx *sql.Tx, a Actor, bookingID, observationID string) (releasedBooking, error) {
	booking := releasedBooking{bookingID: bookingID}
	ctx := r.Context()
	// Take the session lock before locking the booking, in the same order as list publication.
	err := tx.QueryRowContext(ctx, `
		SELECT session_id FROM booking_observation WHERE (facility_id,id,booking_id)=($1,$2,$3)
	`, a.FacilityID, observationID, bookingID).Scan(&booking.sessionID)
	if errors.Is(err, sql.ErrNoRows) {
		return booking, problem(http.StatusNotFound, "not_found")
	}
	if err != nil {
		return booking, err
	}
	if _, err := tx.ExecContext(ctx, "SELECT lock_import_session($1,$2)", a.FacilityID, booking.sessionID); err != nil {
		return booking, err
	}
	var clinicalFactsMatch bool
	var validSource bool
	err = tx.QueryRowContext(ctx, `
		SELECT o.id,o.case_id,o.disposition,
		       obs.epoch_id,s.owner_id,s.deputy_id,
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
		&booking.observationID, &booking.caseID, &booking.disposition, &booking.epochID,
		&booking.ownerID, &booking.deputyID, &clinicalFactsMatch, &validSource)
	if errors.Is(err, sql.ErrNoRows) {
		return booking, problem(http.StatusPreconditionFailed, "version_changed")
	}
	if err != nil {
		return booking, err
	}
	switch {
	case booking.observationID != observationID:
		return booking, problem(http.StatusPreconditionFailed, "version_changed")
	case booking.disposition != "cancelled" && booking.disposition != "deferred":
		return booking, problem(http.StatusUnprocessableEntity, "booking_unreleased")
	case !validSource || !clinicalFactsMatch:
		return booking, problem(http.StatusUnprocessableEntity, "release_needs_review")
	}
	return booking, nil
}

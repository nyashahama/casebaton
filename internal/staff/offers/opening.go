package offers

import (
	"database/sql"
	"errors"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/nyashahama/casebaton/internal/staff/cases"
	"github.com/nyashahama/casebaton/internal/staff/core"
)

const ApproveOpeningOperation = "approve_opening"

// Receipts show what was approved. This read shows the opening's current state.
func OpeningDetail(r *http.Request, tx *sql.Tx, a core.Actor) (core.Reply, error) {
	if err := core.RequireFacilityCommand(r, tx, a, ApproveOpeningOperation); err != nil {
		return core.Reply{}, err
	}
	id := strings.ToLower(r.PathValue("opening"))
	if !core.UUIDPattern.MatchString(id) {
		return core.Reply{}, core.Problem(http.StatusNotFound, "not_found")
	}
	var state, releaseID, sessionID string
	var version int64
	var usableUntil time.Time
	err := tx.QueryRowContext(r.Context(), `
		SELECT o.state,o.version,o.usable_until,o.release_id,e.session_id FROM opening o
		JOIN booking_endpoint e ON (e.facility_id,e.id)=(o.facility_id,o.destination_endpoint_id)
		WHERE (o.facility_id,o.id)=($1,$2)
	`, a.FacilityID, id).Scan(&state, &version, &usableUntil, &releaseID, &sessionID)
	if errors.Is(err, sql.ErrNoRows) {
		return core.Reply{}, core.Problem(http.StatusNotFound, "not_found")
	}
	if err != nil {
		return core.Reply{}, err
	}
	if err := core.AuditAccess(r, tx, a, "opening", "allowed"); err != nil {
		return core.Reply{}, err
	}
	return core.Reply{Header: http.Header{"ETag": {strconv.Quote(strconv.FormatInt(version, 10))}}, Body: map[string]any{
		"openingId": id, "releaseId": releaseID, "sessionId": sessionID, "state": state,
		"version": version, "usableUntil": usableUntil,
	}}, nil
}

type openingApproval struct {
	TaskID           string    `json:"followUpTaskId"`
	ObservationID    string    `json:"bookingObservationId"`
	ResourceCheckRef string    `json:"resourceCheckRef"`
	ObservedAt       time.Time `json:"observedAt"`
	UsableUntil      time.Time `json:"usableUntil"`
}

func ApproveOpening(r *http.Request, tx *sql.Tx, a core.Actor) (core.Reply, error) {
	var input openingApproval
	if err := core.ReadCommandBody(r, &input); err != nil {
		return core.Reply{}, err
	}
	input.TaskID = strings.ToLower(input.TaskID)
	input.ObservationID = strings.ToLower(input.ObservationID)
	input.ResourceCheckRef = strings.TrimSpace(input.ResourceCheckRef)
	input.ObservedAt = input.ObservedAt.UTC()
	input.UsableUntil = input.UsableUntil.UTC()
	if !core.UUIDPattern.MatchString(input.TaskID) || !core.UUIDPattern.MatchString(input.ObservationID) ||
		input.ResourceCheckRef == "" || len(input.ResourceCheckRef) > 512 || strings.ContainsRune(input.ResourceCheckRef, 0) ||
		input.ObservedAt.Year() < 1 || input.ObservedAt.IsZero() || input.UsableUntil.Year() < 1 || input.UsableUntil.IsZero() {
		return core.Reply{}, core.Problem(http.StatusBadRequest, "invalid_opening_approval")
	}
	return core.RunCommand(r, tx, a, ApproveOpeningOperation, "opening", input, func() (core.CommandResult, error) {
		return insertOpening(r, tx, a, input)
	})
}

func insertOpening(r *http.Request, tx *sql.Tx, a core.Actor, input openingApproval) (core.CommandResult, error) {
	ctx := r.Context()
	// The same room or surgeon can appear on different lists. Serialize approvals for the facility.
	if _, err := tx.ExecContext(ctx, "SELECT pg_advisory_xact_lock(hashtextextended($1, 90))", a.FacilityID); err != nil {
		return core.CommandResult{}, err
	}
	var bookingID string
	err := tx.QueryRowContext(ctx, `
		SELECT booking_id FROM work_task
		WHERE (facility_id,id)=($1,$2) AND requirement_kind IN ('displacement_follow_up','patient_follow_up')
		  AND context_kind='booking' AND state<>'withdrawn'
	`, a.FacilityID, input.TaskID).Scan(&bookingID)
	if errors.Is(err, sql.ErrNoRows) {
		return core.CommandResult{}, core.Problem(http.StatusNotFound, "follow_up_unavailable")
	}
	if err != nil {
		return core.CommandResult{}, err
	}
	booking, err := cases.LockReleasedBooking(r, tx, a, bookingID, input.ObservationID)
	if err != nil {
		return core.CommandResult{}, err
	}
	// Guard the task after locking the session and case. A withdrawn task can't support the opening.
	err = tx.QueryRowContext(ctx, `
		SELECT id FROM work_task WHERE (facility_id,id)=($1,$2) AND state<>'withdrawn' FOR SHARE
	`, a.FacilityID, input.TaskID).Scan(&input.TaskID)
	if errors.Is(err, sql.ErrNoRows) {
		return core.CommandResult{}, core.Problem(http.StatusConflict, "follow_up_changed")
	}
	if err != nil {
		return core.CommandResult{}, err
	}
	var capacityVerified, cutoffValid, overlaps bool
	err = tx.QueryRowContext(ctx, `
		SELECT
			s.slot @> o.slot AND (s.room_id,s.surgeon_id) IS NOT DISTINCT FROM (o.room_id,o.surgeon_id)
			AND $3::timestamptz<=clock_timestamp() AND $3::timestamptz+src.list_max_age>clock_timestamp()
			AND NOT EXISTS (
				SELECT FROM source_issue i WHERE (i.facility_id,i.session_id)=(o.facility_id,o.session_id)
				  AND i.resolved_at IS NULL AND (i.booking_id IS NULL OR i.booking_id=o.booking_id)
			),
			$4::timestamptz>clock_timestamp() AND $4::timestamptz<=lower(o.slot),
			EXISTS (
				SELECT FROM booking b
				JOIN booking_observation current ON (current.facility_id,current.id)=(b.facility_id,b.current_observation_id)
				WHERE b.facility_id=o.facility_id AND current.disposition='booked' AND current.slot && o.slot
				  AND (current.room_id=o.room_id OR current.surgeon_id=o.surgeon_id)
			) OR EXISTS (
				SELECT FROM offer_resource_claim claim
				WHERE claim.facility_id=o.facility_id AND claim.released_at IS NULL AND claim.slot && o.slot
				  AND ((claim.resource_kind='room' AND claim.resource_id=o.room_id)
				    OR (claim.resource_kind='surgeon' AND claim.resource_id=o.surgeon_id))
			) OR EXISTS (
				SELECT FROM opening n
				JOIN booking_endpoint e ON (e.facility_id,e.id)=(n.facility_id,n.destination_endpoint_id)
				JOIN theatre_session other ON (other.facility_id,other.id)=(e.facility_id,e.session_id)
				WHERE n.facility_id=o.facility_id AND n.state IN ('staffed','filled') AND e.slot && o.slot
				  AND (e.room_id=o.room_id OR other.surgeon_id=o.surgeon_id)
			)
		FROM booking_observation o
		JOIN theatre_session s ON (s.facility_id,s.id)=(o.facility_id,o.session_id)
		JOIN source_system src ON (src.facility_id,src.id)=(s.facility_id,s.source_id)
		WHERE (o.facility_id,o.id)=($1,$2)
	`, a.FacilityID, booking.ObservationID, input.ObservedAt, input.UsableUntil).Scan(&capacityVerified, &cutoffValid, &overlaps)
	if err != nil {
		return core.CommandResult{}, err
	}
	switch {
	case !capacityVerified:
		return core.CommandResult{}, core.Problem(http.StatusUnprocessableEntity, "capacity_needs_review")
	case !cutoffValid:
		return core.CommandResult{}, core.Problem(http.StatusUnprocessableEntity, "invalid_cutoff")
	case overlaps:
		return core.CommandResult{}, core.Problem(http.StatusConflict, "capacity_occupied")
	}

	// Store the cancellation and the separate resource check as two observations of the same interval.
	var capacityObservation string
	err = tx.QueryRowContext(ctx, `
		INSERT INTO source_observation (facility_id,epoch_id,observation_kind,source_locator,observed_at,observed_by)
		VALUES ($1,$2,'capacity',$3,$4,$5) RETURNING id
	`, a.FacilityID, booking.EpochID, input.ResourceCheckRef, input.ObservedAt, a.StaffID).Scan(&capacityObservation)
	if err != nil {
		return core.CommandResult{}, err
	}
	var vacant, displaced string
	err = tx.QueryRowContext(ctx, `
		WITH endpoints AS (
			INSERT INTO booking_endpoint
				(facility_id,source_observation_id,verifier_staff_id,observed_at,disposition,session_id,room_id,slot,
				 case_id,booking_id,booking_observation_id)
			SELECT o.facility_id,f.observation,$4,f.observed_at,f.disposition,o.session_id,o.room_id,o.slot,
			       CASE WHEN f.disposition='released' THEN o.case_id END,
			       CASE WHEN f.disposition='released' THEN o.booking_id END,
			       CASE WHEN f.disposition='released' THEN o.id END
			FROM booking_observation o
			JOIN source_observation evidence ON (evidence.facility_id,evidence.id)=(o.facility_id,o.source_observation_id)
			CROSS JOIN LATERAL (VALUES ('vacant',$3::uuid,$5::timestamptz),('released',evidence.id,evidence.observed_at))
				f(disposition,observation,observed_at)
			WHERE (o.facility_id,o.id)=($1,$2)
			RETURNING id,disposition
		)
		SELECT (SELECT id FROM endpoints WHERE disposition='vacant'),(SELECT id FROM endpoints WHERE disposition='released')
	`, a.FacilityID, booking.ObservationID, capacityObservation, a.StaffID, input.ObservedAt).Scan(&vacant, &displaced)
	if err != nil {
		return core.CommandResult{}, err
	}
	var releaseID string
	err = tx.QueryRowContext(ctx, `
		INSERT INTO capacity_release (facility_id,endpoint_id,source_observation_id,released_by_staff_id,reason_code,
			displaced_case_id,displaced_endpoint_id,follow_up_task_id)
		VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id
	`, a.FacilityID, vacant, capacityObservation, a.StaffID, booking.Disposition,
		booking.CaseID, displaced, input.TaskID).Scan(&releaseID)
	if err != nil {
		return core.CommandResult{}, err
	}
	var openingID string
	err = tx.QueryRowContext(ctx, `
		INSERT INTO opening (facility_id,release_id,destination_endpoint_id,approved_by_staff_id,usable_until,resource_check_ref)
		VALUES ($1,$2,$3,$4,$5,$6) RETURNING id
	`, a.FacilityID, releaseID, vacant, a.StaffID, input.UsableUntil, input.ResourceCheckRef).Scan(&openingID)
	if err != nil {
		return core.CommandResult{}, err
	}
	return core.CommandResult{Target: openingID, Body: map[string]any{
		"openingId": openingID, "releaseId": releaseID, "sessionId": booking.SessionID,
		"followUpTaskId": input.TaskID, "state": "staffed", "version": 1, "usableUntil": input.UsableUntil,
	}}, nil
}

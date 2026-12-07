package offers

import (
	"context"
	"database/sql"
	"errors"
	"net/http"
	"strings"

	"github.com/nyashahama/casebaton/internal/staff/core"
)

type moveReadback struct {
	moveSourceCheck
	Disposition          string `json:"disposition"`
	BookingObservationID string `json:"bookingObservationId,omitempty"`
	NoDuplicateBooking   bool   `json:"noDuplicateBooking,omitempty"`
}

func (input *moveReadback) valid() bool {
	if !input.moveSourceCheck.valid() {
		return false
	}
	input.BookingObservationID = strings.ToLower(input.BookingObservationID)
	switch input.Disposition {
	case "booked", "released":
		return core.UUIDPattern.MatchString(input.BookingObservationID) && !input.NoDuplicateBooking
	case "vacant", "unavailable", "waiting":
		return input.BookingObservationID == "" && !input.NoDuplicateBooking
	case "placed":
		return input.BookingObservationID == "" && input.NoDuplicateBooking
	default:
		return false
	}
}

func saveMoveReadback(ctx context.Context, tx *sql.Tx, a core.Actor, m MoveRecord, base string, final bool, check *moveReadback) (*string, error) {
	if check == nil {
		return nil, nil
	}
	var id string
	var err error
	if check.BookingObservationID != "" {
		err = tx.QueryRowContext(ctx, projectMoveReadbackSQL, a.FacilityID, base, a.StaffID, m.SubmittedAt, m.CaseID,
			check.Disposition, check.Reference, check.ObservedAt, final, check.BookingObservationID).Scan(&id)
	} else {
		err = tx.QueryRowContext(ctx, attestMoveReadbackSQL, a.FacilityID, base, a.StaffID, m.SubmittedAt, m.CaseID,
			check.Disposition, check.Reference, check.ObservedAt, final, check.NoDuplicateBooking).Scan(&id)
	}
	if errors.Is(err, sql.ErrNoRows) {
		return nil, core.Problem(http.StatusUnprocessableEntity, "move_readback_does_not_match")
	}
	return &id, err
}

// Give the booker IDs from the current list. A moved booking can reuse its ID at the new slot.
func loadMoveBookingObservations(ctx context.Context, tx *sql.Tx, a core.Actor, m *MoveRecord) error {
	return tx.QueryRowContext(ctx, `
		WITH published AS (
			SELECT b.id,b.booking_id,b.disposition,b.slot,b.session_id,obs.observed_at
			FROM booking_observation b
			JOIN booking head ON (head.facility_id,head.id)=(b.facility_id,b.booking_id)
			JOIN source_observation obs ON (obs.facility_id,obs.id)=(b.facility_id,b.source_observation_id)
			JOIN source_epoch ep ON (ep.facility_id,ep.id)=(obs.facility_id,obs.epoch_id)
			WHERE (b.facility_id,b.case_id)=($1,$2) AND ep.active AND (
				b.id=head.current_observation_id OR b.id=(
					SELECT revision.id
					FROM booking_endpoint e
					JOIN booking_observation revision ON (revision.facility_id,revision.booking_id,revision.session_id,revision.room_id,revision.slot)
						=(e.facility_id,e.booking_id,e.session_id,e.room_id,e.slot)
					JOIN source_observation source ON (source.facility_id,source.id)=(revision.facility_id,revision.source_observation_id)
					WHERE (e.facility_id,e.id)=($1,$3) AND source.observed_at >= $4
					  AND revision.disposition IN ('cancelled','deferred')
					ORDER BY source.observed_at DESC,revision.id LIMIT 1
				)
			)
		)
		SELECT coalesce(jsonb_agg(jsonb_build_object('bookingObservationId',p.id,'bookingId',p.booking_id,
		    'disposition',p.disposition,'sessionRef',s.session_ref,'startsAt',lower(p.slot),'endsAt',upper(p.slot),
		    'observedAt',p.observed_at) ORDER BY lower(p.slot),p.id),'[]'::jsonb)
		FROM published p JOIN theatre_session s ON (s.facility_id,s.id)=($1,p.session_id)
	`, a.FacilityID, m.CaseID, m.expectedOrigin, m.SubmittedAt).Scan(&m.BookingObservations)
}

// A booked or released end must point to a real booking observation. Final arrangements may use a third slot.
const projectMoveReadbackSQL = `
WITH checked AS (
	SELECT b.*,obs.epoch_id
	FROM booking_endpoint prior
	JOIN booking_observation b ON (b.facility_id,b.id)=(prior.facility_id,$10)
	JOIN operative_case c ON (c.facility_id,c.id)=(b.facility_id,b.case_id)
	JOIN theatre_session s ON (s.facility_id,s.id)=(b.facility_id,b.session_id)
	JOIN source_observation obs ON (obs.facility_id,obs.id)=(b.facility_id,b.source_observation_id)
	JOIN source_epoch ep ON (ep.facility_id,ep.id)=(obs.facility_id,obs.epoch_id)
	JOIN source_system src ON (src.facility_id,src.id)=(ep.facility_id,ep.source_id)
	WHERE (prior.facility_id,prior.id)=($1,$2) AND ep.active AND ep.source_id=s.source_id
	  AND ($9::boolean AND b.case_id=$5 OR NOT $9 AND (b.session_id,b.room_id,b.slot)=(prior.session_id,prior.room_id,prior.slot))
	  AND (b.listed_procedure,b.listed_side)=(c.procedure_code,c.side)
	  AND (b.room_id,b.surgeon_id)=(s.room_id,s.surgeon_id) AND s.slot @> b.slot
	  AND ($6='booked' AND b.disposition='booked' OR $6='released' AND b.disposition IN ('cancelled','deferred'))
	  AND $8::timestamptz>=greatest($4::timestamptz,obs.observed_at)
	  AND $8<=clock_timestamp() AND $8+src.list_max_age>clock_timestamp()
	  AND NOT EXISTS (SELECT FROM source_issue i WHERE (i.facility_id,i.session_id)=(b.facility_id,b.session_id)
	                  AND i.resolved_at IS NULL AND (i.booking_id IS NULL OR i.booking_id=b.booking_id))
), proof AS (
	INSERT INTO source_observation (facility_id,epoch_id,observation_kind,source_locator,observed_at,observed_by)
	SELECT facility_id,epoch_id,'move_readback',$7,$8,$3 FROM checked RETURNING id,observed_at
)
INSERT INTO booking_endpoint (facility_id,source_observation_id,verifier_staff_id,observed_at,disposition,
    session_id,room_id,slot,case_id,booking_id,booking_observation_id)
SELECT b.facility_id,p.id,$3,p.observed_at,$6,b.session_id,b.room_id,b.slot,b.case_id,b.booking_id,b.id
FROM checked b CROSS JOIN proof p RETURNING id
`

// A manual check can describe an empty slot, unavailable capacity, or the waiting-list entry.
const attestMoveReadbackSQL = `
WITH checked AS (
	SELECT prior.*,old.epoch_id,c.waiting_list_ref AS case_waiting_ref
	FROM booking_endpoint prior
	JOIN operative_case c ON (c.facility_id,c.id)=(prior.facility_id,$5)
	JOIN source_observation old ON (old.facility_id,old.id)=(prior.facility_id,prior.source_observation_id)
	JOIN source_epoch ep ON (ep.facility_id,ep.id)=(old.facility_id,old.epoch_id)
	JOIN source_system src ON (src.facility_id,src.id)=(ep.facility_id,ep.source_id)
	LEFT JOIN theatre_session s ON (s.facility_id,s.id)=(prior.facility_id,prior.session_id)
	WHERE (prior.facility_id,prior.id)=($1,$2) AND ep.active AND (s.id IS NULL OR ep.source_id=s.source_id)
	  AND $8::timestamptz>=greatest($4::timestamptz,old.observed_at)
	  AND $8<=clock_timestamp() AND $8+src.list_max_age>clock_timestamp()
	  AND (
	      ($6 IN ('waiting','placed') AND ($9::boolean OR prior.waiting_list_ref=c.waiting_list_ref)
	       AND (SELECT count(*) FROM booking b JOIN booking_observation now
	            ON (now.facility_id,now.id)=(b.facility_id,b.current_observation_id)
	            WHERE (b.facility_id,b.case_id)=(c.facility_id,c.id) AND now.disposition='booked')
	           <=CASE WHEN $6='placed' THEN 1 ELSE 0 END)
	   OR ($6 IN ('vacant','unavailable') AND prior.session_id IS NOT NULL AND NOT $9
	       AND ($6='unavailable' OR (
	           NOT EXISTS (SELECT FROM source_issue i WHERE (i.facility_id,i.session_id)=(prior.facility_id,prior.session_id)
	                       AND i.resolved_at IS NULL)
	           AND NOT EXISTS (
	               SELECT FROM booking b JOIN booking_observation now ON (now.facility_id,now.id)=(b.facility_id,b.current_observation_id)
	               WHERE b.facility_id=prior.facility_id AND now.disposition='booked' AND now.slot && prior.slot
	                 AND (now.room_id=prior.room_id OR now.surgeon_id=s.surgeon_id)
	           )
	       )))
	  )
), proof AS (
	INSERT INTO source_observation (facility_id,epoch_id,observation_kind,source_locator,observed_at,observed_by)
	SELECT facility_id,epoch_id,'move_readback',$7,$8,$3 FROM checked RETURNING id,observed_at
)
INSERT INTO booking_endpoint (facility_id,source_observation_id,verifier_staff_id,observed_at,disposition,
    session_id,room_id,slot,case_id,waiting_list_ref,no_duplicate_booking)
SELECT e.facility_id,p.id,$3,p.observed_at,$6,
       CASE WHEN $6 IN ('vacant','unavailable') THEN e.session_id END,
       CASE WHEN $6 IN ('vacant','unavailable') THEN e.room_id END,
       CASE WHEN $6 IN ('vacant','unavailable') THEN e.slot END,
       CASE WHEN $6 IN ('waiting','placed') THEN $5::uuid END,
       CASE WHEN $6 IN ('waiting','placed') THEN e.case_waiting_ref END,
       CASE WHEN $6='placed' THEN $10::boolean END
FROM checked e CROSS JOIN proof p RETURNING id
`

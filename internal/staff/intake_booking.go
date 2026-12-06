package staff

import (
	"context"
	"database/sql"
	"errors"
	"net/http"
	"strings"
)

type intakeCaseObservation struct {
	intakeProof
	CaseRef        string `json:"caseRef"`
	BookingRef     string `json:"bookingRef,omitempty"`
	WaitingListRef string `json:"waitingListRef,omitempty"`
}

func registerBookingIdentity(r *http.Request, tx *sql.Tx, a Actor) (Reply, error) {
	return runIntakeCaseCommand(r, tx, a, registerBookingIdentityOperation, "booking")
}

func recordWaitingObservation(r *http.Request, tx *sql.Tx, a Actor) (Reply, error) {
	return runIntakeCaseCommand(r, tx, a, recordWaitingObservationOperation, "booking_endpoint")
}

func runIntakeCaseCommand(r *http.Request, tx *sql.Tx, a Actor, operation, object string) (Reply, error) {
	ctx := r.Context()
	source, err := intakeSourceAccess(r, tx, a, operation)
	if err != nil {
		return Reply{}, err
	}
	caseID := strings.ToLower(r.PathValue("case"))
	if err := requireCase(ctx, tx, a, "view_case", caseID); err != nil {
		return Reply{}, err
	}
	version, err := fundingExpectedVersion(r)
	if err != nil {
		return Reply{}, err
	}
	var in intakeCaseObservation
	if err := readCommandBody(r, &in); err != nil {
		return Reply{}, err
	}
	isBooking := operation == registerBookingIdentityOperation
	validRef := isBooking && importKey(in.BookingRef) && in.WaitingListRef == "" ||
		!isBooking && importKey(in.WaitingListRef) && in.BookingRef == ""
	if !in.intakeProof.valid() || !importKey(in.CaseRef) || !validRef {
		return Reply{}, problem(http.StatusUnprocessableEntity, "invalid_intake_observation")
	}
	intent := struct {
		Source  string
		Case    string
		Version int64
		Input   intakeCaseObservation
	}{source, caseID, version, in}
	return runAuthorizedCommand(r, tx, a, operation, object, intent, http.StatusCreated, nil, func() (siteCommandResult, error) {
		w, err := beginIntakeWrite(ctx, tx, a, source, operation, in.intakeProof)
		if err != nil {
			return siteCommandResult{}, err
		}
		if err := w.lockCaseLinks(ctx, tx, caseID, in.CaseRef, in.BookingRef); err != nil {
			return siteCommandResult{}, err
		}
		waitingRef, err := w.confirmCaseIdentity(ctx, tx, caseID, in.CaseRef, version)
		if err != nil {
			return siteCommandResult{}, err
		}
		if err := requireCase(ctx, tx, a, "view_case", caseID); err != nil {
			return siteCommandResult{}, err
		}
		if isBooking {
			return w.registerBookingIdentity(ctx, tx, caseID, in.BookingRef, version)
		}
		if in.WaitingListRef != waitingRef {
			return siteCommandResult{}, problem(http.StatusConflict, "waiting_list_conflict")
		}
		return w.recordWaitingObservation(ctx, tx, caseID, waitingRef, version)
	})
}

// Match the roster worker's entity lock order. Take the patient locks as part
// of the same statement, since source review can retract a patient identity.
func (w intakeWrite) lockCaseLinks(ctx context.Context, tx *sql.Tx, caseID, caseRef, bookingRef string) error {
	_, err := tx.ExecContext(ctx, `
		WITH patient_keys AS (
		    SELECT DISTINCT e.issuer,e.external_key FROM operative_case c
		    JOIN identity_link_revision r ON (r.facility_id,r.person_id)=(c.facility_id,c.person_id)
		    JOIN source_entity e ON (e.facility_id,e.id)=(r.facility_id,r.entity_id)
		    WHERE (c.facility_id,c.id,e.epoch_id)=($1,$4,$2)
		), all_keys AS (
		    SELECT $5::text AS "Case",$6::text AS "Booking",issuer AS "Issuer",external_key AS "Person" FROM patient_keys
		    UNION ALL SELECT $5,$6,NULL,NULL
		)
		SELECT lock_import_links($1,$2,$3,jsonb_agg(to_jsonb(all_keys))) FROM all_keys
	`, w.actor.FacilityID, w.epoch, w.namespace, caseID, caseRef, bookingRef)
	return err
}

func (w intakeWrite) confirmCaseIdentity(ctx context.Context, tx *sql.Tx, caseID, caseRef string, version int64) (string, error) {
	_, target, err := w.findLink(ctx, tx, "case", w.namespace, caseRef)
	if err != nil {
		return "", err
	}
	if target == nil || *target != caseID {
		return "", problem(http.StatusConflict, "identity_conflict")
	}
	var prior int64
	var waitingRef string
	err = tx.QueryRowContext(ctx, `
		SELECT c.version,c.waiting_list_ref FROM operative_case c
		WHERE (c.facility_id,c.id)=($1,$2) AND EXISTS (
		    SELECT FROM source_entity e JOIN LATERAL (
		        SELECT person_id FROM identity_link_revision WHERE (facility_id,entity_id)=(e.facility_id,e.id)
		        ORDER BY revision DESC LIMIT 1
		    ) current ON current.person_id=c.person_id
		    WHERE (e.facility_id,e.epoch_id,e.entity_kind)=($1,$3,'patient')
		)
		FOR UPDATE OF c
	`, w.actor.FacilityID, caseID, w.epoch).Scan(&prior, &waitingRef)
	if errors.Is(err, sql.ErrNoRows) {
		return "", problem(http.StatusConflict, "identity_conflict")
	}
	if err != nil {
		return "", err
	}
	if version != prior {
		return "", problem(http.StatusPreconditionFailed, "version_changed")
	}
	return waitingRef, nil
}

func (w intakeWrite) registerBookingIdentity(ctx context.Context, tx *sql.Tx, caseID, bookingRef string, version int64) (siteCommandResult, error) {
	if err := w.checkIdentityHistory(ctx, tx, "booking", w.namespace, bookingRef, ""); err != nil {
		return siteCommandResult{}, err
	}
	var bookingID string
	err := tx.QueryRowContext(ctx, "INSERT INTO booking (facility_id,case_id) VALUES ($1,$2) RETURNING id",
		w.actor.FacilityID, caseID).Scan(&bookingID)
	if err != nil {
		return siteCommandResult{}, err
	}
	if err := w.linkNew(ctx, tx, "booking", w.namespace, bookingRef, bookingID); err != nil {
		return siteCommandResult{}, err
	}
	result := w.result(caseID)
	result.auditRef = bookingID
	result.body["bookingId"], result.body["caseId"], result.body["caseVersion"] = bookingID, caseID, version
	return result, nil
}

func (w intakeWrite) recordWaitingObservation(ctx context.Context, tx *sql.Tx, caseID, ref string, version int64) (siteCommandResult, error) {
	var endpoint string
	err := tx.QueryRowContext(ctx, `
		INSERT INTO booking_endpoint (facility_id,source_observation_id,verifier_staff_id,observed_at,disposition,case_id,waiting_list_ref)
		SELECT $1,proof.id,$4,proof.observed_at,'waiting',$2,$3
		FROM source_observation proof JOIN operative_case c ON (c.facility_id,c.id)=($1,$2)
		WHERE (proof.facility_id,proof.id)=($1,$5) AND proof.observed_at>=c.waiting_since
		  AND NOT EXISTS (
		      SELECT FROM booking b JOIN booking_observation curr ON (curr.facility_id,curr.id)=(b.facility_id,b.current_observation_id)
		      WHERE (b.facility_id,b.case_id)=($1,$2) AND curr.disposition='booked'
		  )
		  AND NOT EXISTS (
		      SELECT FROM booking_endpoint old JOIN source_observation source
		          ON (source.facility_id,source.id)=(old.facility_id,old.source_observation_id)
		      WHERE (old.facility_id,old.case_id)=($1,$2) AND old.disposition IN ('waiting','placed')
		        AND source.observation_kind <> 'move_check' AND source.observed_at>=proof.observed_at
		  )
		RETURNING id
	`, w.actor.FacilityID, caseID, ref, w.actor.StaffID, w.proof).Scan(&endpoint)
	if errors.Is(err, sql.ErrNoRows) {
		return siteCommandResult{}, problem(http.StatusConflict, "waiting_list_conflict")
	}
	if err != nil {
		return siteCommandResult{}, err
	}
	result := w.result(caseID)
	result.auditRef = endpoint
	result.body["endpointId"], result.body["caseId"], result.body["caseVersion"] = endpoint, caseID, version
	return result, nil
}

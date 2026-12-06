package staff

import (
	"context"
	"database/sql"
	"encoding/json"
	"net/http"
	"strconv"
	"strings"
	"time"
)

const authorisePatientContactOperation = "authorise_patient_contact"
const recordPatientContactOperation = "record_patient_contact"
const supervisePatientContactOperation = "supervise_patient_contact"
const patientContactTaskKind = "patient_contact_follow_up"
const verifyContactRecordReason = "verify contact before making another attempt"

type contactProof struct {
	BookingID             string `json:"bookingId"`
	BookingObservationID  string `json:"bookingObservationId"`
	PermissionID          string `json:"permissionId"`
	RecipientRef          string `json:"recipientRef"`
	RecipientAuthorityRef string `json:"recipientAuthorityRef"`
	VerifiedChannelRef    string `json:"verifiedChannelRef"`
}

func (p *contactProof) valid() bool {
	for _, id := range []*string{&p.BookingID, &p.BookingObservationID, &p.PermissionID} {
		*id = strings.ToLower(*id)
		if !fundingUUID.MatchString(*id) {
			return false
		}
	}
	for _, ref := range []*string{&p.RecipientRef, &p.RecipientAuthorityRef, &p.VerifiedChannelRef} {
		*ref = strings.TrimSpace(*ref)
		if !validMoveReference(*ref) {
			return false
		}
	}
	return true
}

type patientContactInstruction struct {
	BookingID            string    `json:"bookingId"`
	BookingObservationID string    `json:"bookingObservationId"`
	Channel              string    `json:"channel"`
	VerifiedChannelRef   string    `json:"verifiedChannelRef"`
	StartsAt             time.Time `json:"startsAt"`
	EndsAt               time.Time `json:"endsAt"`
	UsableUntil          time.Time `json:"usableUntil"`
}

type contactFacts struct {
	instruction patientContactInstruction
	proof       contactProof
	blocker     string
}

func loadContactFacts(ctx context.Context, tx *sql.Tx, a Actor, m moveRecord, o offerRecord) (contactFacts, error) {
	var f contactFacts
	i := &f.instruction
	err := tx.QueryRowContext(ctx, `
		SELECT b.id,observed.id,p.id,p.respondent_ref,p.authority_ref,p.verified_channel_ref,p.channel,
		       lower(observed.slot),upper(observed.slot),
		       least(clock_timestamp()+interval '2 minutes',lower(observed.slot),
		             e.observed_at+src.list_max_age,source.observed_at+src.list_max_age),
		       CASE
		           WHEN n.state='withdrawn' THEN 'opening_withdrawn'
		           WHEN has_contact_hold(b.facility_id,b.case_id) OR r.confirmation_suppressed THEN 'contact_held'
		           WHEN EXISTS (
		               SELECT FROM readiness_evidence adverse
		               WHERE (adverse.facility_id,adverse.case_id)=(b.facility_id,b.case_id)
		                 AND adverse.kind='clinical' AND adverse.status IN ('withdrawn','unavailable','denied','needs_review')
		                 AND (adverse.booking_id IS NULL OR adverse.booking_id=b.id)
		                 AND (adverse.opening_id IS NULL OR adverse.opening_id=$4)
		                 AND NOT EXISTS (SELECT FROM readiness_evidence newer
		                     WHERE (newer.facility_id,newer.supersedes_id)=(adverse.facility_id,adverse.id))
		           ) THEN 'contact_held'
		           WHEN b.current_observation_id IS DISTINCT FROM observed.id THEN 'booking_changed'
		           WHEN has_other_current_booking(b.facility_id,b.case_id,b.id) THEN 'booking_conflict'
		           WHEN observed.disposition <> 'booked' OR observed.listed_procedure IS DISTINCT FROM c.procedure_code
		             OR observed.listed_side IS DISTINCT FROM c.side OR NOT epoch.active OR src.list_max_age IS NULL
		             OR EXISTS (SELECT FROM source_issue issue
		                 WHERE (issue.facility_id,issue.session_id)=(b.facility_id,observed.session_id)
		                   AND issue.resolved_at IS NULL AND (issue.booking_id IS NULL OR issue.booking_id=b.id))
		             OR clock_timestamp() >= least(lower(observed.slot),e.observed_at+src.list_max_age,source.observed_at+src.list_max_age)
		             THEN 'booking_needs_readback'
		           WHEN NOT eligible_decision(b.facility_id,d.id,'submit') THEN 'permission_changed'
		           WHEN p.restrictions_ref IS NOT NULL OR (p.preferred_dates IS NOT NULL
		             AND NOT p.preferred_dates @> (lower(observed.slot) AT TIME ZONE facility.timezone)::date)
		             THEN 'preference_needs_review'
		           ELSE ''
		       END
		FROM move_reconciliation r
		JOIN booking_endpoint e ON (e.facility_id,e.id)=(r.facility_id,r.destination_endpoint_id)
		JOIN booking_observation observed ON (observed.facility_id,observed.id)=(e.facility_id,e.booking_observation_id)
		JOIN booking b ON (b.facility_id,b.id)=(observed.facility_id,observed.booking_id)
		JOIN operative_case c ON (c.facility_id,c.id)=(b.facility_id,b.case_id)
		JOIN facility ON facility.id=b.facility_id
		JOIN opening n ON (n.facility_id,n.id)=(r.facility_id,$4)
		JOIN source_observation source ON (source.facility_id,source.id)=(e.facility_id,e.source_observation_id)
		JOIN source_epoch epoch ON (epoch.facility_id,epoch.id)=(source.facility_id,source.epoch_id)
		JOIN source_system src ON (src.facility_id,src.id)=(epoch.facility_id,epoch.source_id)
		JOIN eligibility_decision d ON (d.facility_id,d.id)=(r.facility_id,$3)
		JOIN reserve_permission p ON (p.facility_id,p.id)=(d.facility_id,d.permission_id)
		WHERE (r.facility_id,r.id)=($1,$2)
		FOR SHARE OF b
	`, a.FacilityID, m.ReconciliationID, m.submissionID, o.OpeningID).Scan(
		&i.BookingID, &i.BookingObservationID, &f.proof.PermissionID, &f.proof.RecipientRef,
		&f.proof.RecipientAuthorityRef, &i.VerifiedChannelRef, &i.Channel, &i.StartsAt, &i.EndsAt, &i.UsableUntil, &f.blocker)
	f.proof.BookingID, f.proof.BookingObservationID, f.proof.VerifiedChannelRef = i.BookingID, i.BookingObservationID, i.VerifiedChannelRef
	return f, err
}

func (s *server) authorisePatientContact(r *http.Request, tx *sql.Tx, a Actor) (Reply, error) {
	var input contactProof
	if err := readCommandBody(r, &input); err != nil {
		return Reply{}, err
	}
	if !input.valid() {
		return Reply{}, problem(http.StatusUnprocessableEntity, "contact_proof_required")
	}
	var instruction *patientContactInstruction
	reply, err := runMoveCommand(r, tx, a, authorisePatientContactOperation, input, func(m moveRecord, o offerRecord) (siteCommandResult, error) {
		var result siteCommandResult
		var err error
		result, instruction, err = s.tryPatientContact(r, tx, a, m, o, input)
		return result, err
	})
	if err != nil || instruction == nil {
		return reply, err
	}

	// Only the fresh response may show the booking and channel for the call.
	var first map[string]any
	if err := json.Unmarshal(reply.Body.(json.RawMessage), &first); err != nil {
		return Reply{}, err
	}
	first["contactStatus"] = "authorised"
	first["instruction"] = instruction
	reply.Body = first
	return reply, nil
}

func (s *server) tryPatientContact(r *http.Request, tx *sql.Tx, a Actor, m moveRecord, o offerRecord, input contactProof) (siteCommandResult, *patientContactInstruction, error) {
	if err := requireEffectsOpen(a); err != nil {
		return siteCommandResult{}, nil, err
	}
	if m.State != "confirmed" {
		return siteCommandResult{}, nil, problem(http.StatusConflict, "move_not_confirmed")
	}
	ctx := r.Context()
	result := siteCommandResult{target: m.ID, body: moveCommandBody(m)}
	result.body["contactStatus"] = "verify_contact_record"
	f, err := loadContactFacts(ctx, tx, a, m, o)
	if err != nil {
		return result, nil, err
	}
	if f.proof.BookingID != input.BookingID || f.proof.BookingObservationID != input.BookingObservationID {
		return result, nil, problem(http.StatusPreconditionFailed, "booking_observation_changed")
	}
	if f.blocker == "" && input != f.proof {
		return result, nil, problem(http.StatusUnprocessableEntity, "contact_proof_does_not_match")
	}

	attempt, err := findContactAttempt(ctx, tx, a, m, "")
	if err != nil {
		return result, nil, err
	}
	if attempt.ID != "" {
		result.body["attemptId"] = attempt.ID
	}
	if f.blocker != "" {
		result.body["contactStatus"], result.body["reason"] = "suppressed", f.blocker
		return result, nil, saveContactCallback(ctx, tx, a, m, o, result.body, f.blocker)
	}
	if attempt.ID != "" {
		_, err := readContactCallback(ctx, tx, a, m, o, result.body)
		return result, nil, err
	}

	// Hold the site switch before marking issuance.
	_, err = tx.ExecContext(ctx, "SELECT require_site_action($1,'contact')", a.FacilityID)
	if err != nil {
		return result, nil, moveStateError(err, "contact_disabled")
	}
	journal, ok := s.site.BookingJournal.(ContactEffectJournal)
	if !ok {
		return result, nil, saveContactCallback(ctx, tx, a, m, o, result.body, verifyContactRecordReason)
	}
	ref, fresh, err := journal.MarkContact(ctx, a.FacilityID, m.ID, a.RecoveryGeneration)
	if err != nil || !fresh {
		return result, nil, saveContactCallback(ctx, tx, a, m, o, result.body, verifyContactRecordReason)
	}
	if err := requireFacilityCommand(r, tx, a, authorisePatientContactOperation); err != nil {
		return result, nil, err
	}
	f, err = loadContactFacts(ctx, tx, a, m, o)
	if err != nil {
		return result, nil, err
	}
	if f.blocker != "" {
		result.body["contactStatus"], result.body["reason"] = "suppressed", f.blocker
		return result, nil, saveContactCallback(ctx, tx, a, m, o, result.body, f.blocker)
	}

	_, err = tx.ExecContext(ctx, `
		INSERT INTO effect_marker_reference (facility_id,effect_key,effect_kind,recovery_generation,executor_staff_id,journal_reference)
		VALUES ($1,$2,'contact',$3,$4,$5)
	`, a.FacilityID, m.ID, a.RecoveryGeneration, a.StaffID, ref)
	if err != nil {
		return result, nil, err
	}
	err = tx.QueryRowContext(ctx, `
		INSERT INTO contact_attempt (facility_id,case_id,offer_id,move_id,booking_id,booking_observation_id,purpose,owner_staff_id,
		    channel,verified_channel_ref,recipient_authority_ref,effect_key,recovery_generation)
		VALUES ($1,$2,$3,$4,$5,$6,'official_confirmation',$7,$8,$9,$10,$4,$11) RETURNING id
	`, a.FacilityID, m.CaseID, m.OfferID, m.ID, input.BookingID, input.BookingObservationID, a.StaffID,
		f.instruction.Channel, input.VerifiedChannelRef, input.RecipientAuthorityRef, a.RecoveryGeneration).Scan(&attempt.ID)
	if err != nil {
		return result, nil, moveStateError(err, "contact_no_longer_authorised")
	}
	result.body["attemptId"] = attempt.ID
	err = saveContactCallback(ctx, tx, a, m, o, result.body, "verify contact result")
	return result, &f.instruction, err
}

func patientContactDetail(r *http.Request, tx *sql.Tx, a Actor) (Reply, error) {
	ctx := r.Context()
	allowed, err := hasFacility(ctx, tx, a, authorisePatientContactOperation)
	if err != nil {
		return Reply{}, err
	}
	if !allowed {
		if err := requireFacilityCommand(r, tx, a, recordPatientContactOperation); err != nil {
			return Reply{}, err
		}
	}
	m, err := readMove(ctx, tx, a, strings.ToLower(r.PathValue("move")), false)
	if err != nil {
		return Reply{}, err
	}
	if err := holdFundingCaseAccess(ctx, tx, a, "view_case", m.CaseID); err != nil {
		return Reply{}, err
	}
	body := moveCommandBody(m)
	body["contactStatus"] = "move_not_confirmed"
	if m.State == "confirmed" {
		o, err := readOffer(ctx, tx, a, m.OfferID)
		if err != nil {
			return Reply{}, err
		}
		f, err := loadContactFacts(ctx, tx, a, m, o)
		if err != nil {
			return Reply{}, err
		}
		attempt, err := findContactAttempt(ctx, tx, a, m, "")
		if err != nil {
			return Reply{}, err
		}
		needsContactReview, err := readContactCallback(ctx, tx, a, m, o, body)
		if err != nil {
			return Reply{}, err
		}
		var enabled bool
		if err := tx.QueryRowContext(ctx, "SELECT contact_enabled FROM site_control WHERE facility_id=$1", a.FacilityID).Scan(&enabled); err != nil {
			return Reply{}, err
		}
		body["contactStatus"] = "ready_for_verification"
		switch {
		case f.blocker != "":
			body["contactStatus"], body["reason"] = "suppressed", f.blocker
		case attempt.Outcome != nil:
			body["contactStatus"] = "outcome_recorded"
		case needsContactReview || attempt.ID != "":
			body["contactStatus"] = "verify_contact_record"
		case a.EffectsFenced:
			body["contactStatus"], body["reason"] = "suppressed", "effects_fenced"
		case !enabled:
			body["contactStatus"], body["reason"] = "suppressed", "contact_disabled"
		}
		if body["contactStatus"] == "ready_for_verification" {
			body["bookingId"], body["bookingObservationId"], body["permissionId"] = f.proof.BookingID, f.proof.BookingObservationID, f.proof.PermissionID
			body["channel"] = f.instruction.Channel
		}
		if attempt.ID != "" {
			body["attemptId"], body["attemptOwnerStaffId"] = attempt.ID, attempt.Owner
		}
		if attempt.Outcome != nil {
			body["outcome"] = *attempt.Outcome
		}
	} else if m.FollowUpTaskID != nil && m.NextReviewAt != nil {
		body["followUpTaskId"], body["ownerStaffId"], body["nextReviewAt"] = m.FollowUpTaskID, m.ownerID, m.NextReviewAt
	}
	if err := auditAccess(r, tx, a, "contact_attempt", "allowed"); err != nil {
		return Reply{}, err
	}
	return Reply{Body: body, Header: http.Header{"ETag": {strconv.Quote(strconv.FormatInt(m.Version, 10))}}}, nil
}

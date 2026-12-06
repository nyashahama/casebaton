package staff

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"net/http"
	"slices"
	"strings"
	"time"

	"github.com/jackc/pgx/v5/pgconn"
)

const createOfferOperation = "create_offer"

type offerInput struct {
	CaseID                   string `json:"caseId"`
	CaseVersion              int64  `json:"caseVersion"`
	PolicyID                 string `json:"policyId"`
	PermissionVersion        int    `json:"permissionVersion"`
	OriginObservationID      string `json:"originObservationId"`
	DestinationObservationID string `json:"destinationObservationId"`
}

func createOffer(r *http.Request, tx *sql.Tx, a Actor) (Reply, error) {
	if err := requireFacilityCommand(r, tx, a, createOfferOperation); err != nil {
		return Reply{}, err
	}
	openingID := strings.ToLower(r.PathValue("opening"))
	if !fundingUUID.MatchString(openingID) {
		return Reply{}, problem(http.StatusNotFound, "not_found")
	}
	version, err := fundingExpectedVersion(r)
	if err != nil {
		return Reply{}, err
	}
	var input offerInput
	if err := readCommandBody(r, &input); err != nil {
		return Reply{}, err
	}
	for _, id := range []*string{&input.CaseID, &input.PolicyID, &input.OriginObservationID, &input.DestinationObservationID} {
		*id = strings.ToLower(*id)
		if !fundingUUID.MatchString(*id) {
			return Reply{}, problem(http.StatusBadRequest, "invalid_offer_context")
		}
	}
	if input.CaseVersion < 1 || input.PermissionVersion < 1 {
		return Reply{}, problem(http.StatusBadRequest, "invalid_offer_context")
	}
	if err := requireCase(r.Context(), tx, a, "view_case", input.CaseID); err != nil {
		return Reply{}, err
	}

	intent := struct {
		OpeningID string
		Version   int64
		Offer     offerInput
	}{openingID, version, input}
	reply, err := runSiteCommand(r, tx, a, createOfferOperation, "offer", intent, func() (siteCommandResult, error) {
		return insertOffer(r.Context(), tx, a, openingID, version, input)
	})
	if err != nil {
		return Reply{}, err
	}
	// A replay also needs current case access. The saved receipt does not grant it.
	if err := holdFundingCaseAccess(r.Context(), tx, a, "view_case", input.CaseID); err != nil {
		return Reply{}, err
	}
	return reply, nil
}

type offerCandidate struct {
	caseVersion       int64
	personID          string
	permissionID      string
	permissionVersion int
	bookingID         *string
	originID          *string
	destinationID     string
	blockers          []string
	evidenceIDs       []string
	higherPriority    bool
}

func readOfferCandidate(ctx context.Context, tx *sql.Tx, a Actor, openingID string, version int64, caseID, policyID string, policy candidatePolicy, exceptOfferID any) (offerCandidate, error) {
	var c offerCandidate
	requirements, err := json.Marshal(policy.Requirements)
	if err != nil {
		return c, err
	}
	var blockers, proof []byte
	err = tx.QueryRowContext(ctx, offerCandidateSQL, a.FacilityID, openingID, nil, policyID, policy.PriorityOrder,
		requirements, version, exceptOfferID, caseID).Scan(&c.caseVersion, &c.personID, &c.permissionID, &c.permissionVersion,
		&c.bookingID, &c.originID, &c.destinationID, &blockers, &proof, &c.higherPriority)
	if errors.Is(err, sql.ErrNoRows) {
		return c, problem(http.StatusUnprocessableEntity, "candidate_not_eligible")
	}
	if err != nil {
		return c, err
	}
	if err := json.Unmarshal(blockers, &c.blockers); err != nil {
		return c, err
	}
	return c, json.Unmarshal(proof, &c.evidenceIDs)
}

func lockOfferCase(ctx context.Context, tx *sql.Tx, a Actor, caseID string) error {
	var id string
	err := tx.QueryRowContext(ctx, "SELECT id FROM operative_case WHERE (facility_id,id)=($1,$2) FOR UPDATE",
		a.FacilityID, caseID).Scan(&id)
	if errors.Is(err, sql.ErrNoRows) {
		return problem(http.StatusNotFound, "not_found")
	}
	if err != nil {
		return err
	}
	return requireCase(ctx, tx, a, "view_case", caseID)
}

func insertOffer(ctx context.Context, tx *sql.Tx, a Actor, openingID string, version int64, input offerInput) (siteCommandResult, error) {
	if err := requireEffectsOpen(a); err != nil {
		return siteCommandResult{}, err
	}
	var found bool
	if err := tx.QueryRowContext(ctx, "SELECT lock_offer_context($1,$2,$3)", openingID, input.CaseID, input.OriginObservationID).Scan(&found); err != nil {
		return siteCommandResult{}, err
	}
	if !found {
		return siteCommandResult{}, problem(http.StatusNotFound, "not_found")
	}
	if err := lockOfferCase(ctx, tx, a, input.CaseID); err != nil {
		return siteCommandResult{}, err
	}

	policyID, policy, err := readCandidatePolicy(ctx, tx, a.FacilityID, openingID)
	if err != nil {
		return siteCommandResult{}, err
	}
	var openingVersion int64
	var expiry time.Time
	var offerWindow json.RawMessage
	var offersEnabled bool
	var destinationEndpoint string
	err = tx.QueryRowContext(ctx, `
		SELECT o.version,o.usable_until,coalesce(p.rules->'offerWindowMinutes','null'::jsonb),
		       sc.offers_enabled,o.destination_endpoint_id
		FROM opening o JOIN site_control sc ON sc.facility_id=o.facility_id
		JOIN site_policy p ON (p.facility_id,p.id)=(sc.facility_id,sc.policy_id)
		WHERE (o.facility_id,o.id) = ($1,$2)
	`, a.FacilityID, openingID).Scan(&openingVersion, &expiry, &offerWindow, &offersEnabled, &destinationEndpoint)
	if err != nil {
		return siteCommandResult{}, err
	}
	if openingVersion != version || policyID != input.PolicyID {
		return siteCommandResult{}, problem(http.StatusPreconditionFailed, "version_changed")
	}
	if !offersEnabled {
		return siteCommandResult{}, problem(http.StatusConflict, "offers_disabled")
	}
	var minutes int
	if json.Unmarshal(offerWindow, &minutes) != nil || minutes < 1 || minutes > 1440 {
		return siteCommandResult{}, problem(http.StatusUnprocessableEntity, "offer_window_required")
	}

	candidate, err := readOfferCandidate(ctx, tx, a, openingID, version, input.CaseID, policyID, policy, nil)
	if err != nil {
		return siteCommandResult{}, err
	}
	if candidate.caseVersion != input.CaseVersion || candidate.permissionVersion != input.PermissionVersion ||
		candidate.originID == nil || *candidate.originID != input.OriginObservationID || candidate.destinationID != input.DestinationObservationID {
		return siteCommandResult{}, problem(http.StatusPreconditionFailed, "version_changed")
	}
	if slices.Contains(candidate.blockers, "resource_claimed") || slices.Contains(candidate.blockers, "patient_claimed") {
		return siteCommandResult{}, problem(http.StatusConflict, "resource_claimed")
	}
	if len(candidate.blockers) > 0 {
		return siteCommandResult{}, problem(http.StatusUnprocessableEntity, "candidate_not_eligible")
	}
	// A higher-priority patient blocks the offer unless a reviewer approved this departure.
	departureID, reasonCode := "", "current_evidence"
	if candidate.higherPriority {
		departureID, err = claimApprovedDeparture(ctx, tx, a, openingID, version, input.CaseID)
		if err != nil {
			return siteCommandResult{}, err
		}
		if departureID == "" {
			return siteCommandResult{}, problem(http.StatusConflict, "higher_priority_candidate")
		}
		reasonCode = "approved_priority_departure"
	}

	// Waiting candidates already have a verified endpoint. Derive booked endpoints from the held observation.
	originEndpoint := input.OriginObservationID
	if candidate.bookingID != nil {
		err = tx.QueryRowContext(ctx, `
			INSERT INTO booking_endpoint (facility_id,source_observation_id,verifier_staff_id,observed_at,
			    disposition,session_id,room_id,slot,case_id,booking_id,booking_observation_id)
			SELECT b.facility_id,b.source_observation_id,$3,s.observed_at,'booked',b.session_id,b.room_id,b.slot,b.case_id,b.booking_id,b.id
			FROM booking_observation b JOIN source_observation s ON (s.facility_id,s.id)=(b.facility_id,b.source_observation_id)
			WHERE (b.facility_id,b.id)=($1,$2) RETURNING id
		`, a.FacilityID, *candidate.originID, a.StaffID).Scan(&originEndpoint)
		if err != nil {
			return siteCommandResult{}, err
		}
	}

	var decision string
	err = tx.QueryRowContext(ctx, `
		INSERT INTO eligibility_decision (facility_id,case_id,opening_id,policy_id,permission_id,gate,evaluated_by_staff_id,reason_code)
		VALUES ($1,$2,$3,$4,$5,'offer',$6,$7) RETURNING id
	`, a.FacilityID, input.CaseID, openingID, policyID, candidate.permissionID, a.StaffID, reasonCode).Scan(&decision)
	if err != nil {
		return siteCommandResult{}, err
	}
	if _, err = tx.ExecContext(ctx, `
		INSERT INTO eligibility_evidence (facility_id,decision_id,case_id,evidence_id)
		SELECT $1,$2,$3,id::uuid FROM unnest($4::text[]) id
	`, a.FacilityID, decision, input.CaseID, candidate.evidenceIDs); err != nil {
		return siteCommandResult{}, err
	}

	// The offer trigger claims the patient, room and surgeon in this same transaction.
	var offerID string
	err = tx.QueryRowContext(ctx, `
		INSERT INTO offer (facility_id,case_id,person_id,opening_id,eligibility_id,origin_endpoint_id,
		    destination_endpoint_id,clerk_staff_id,expires_at)
		VALUES ($1,$2,$3,$4,$5,$6,$7,$8,least($9::timestamptz,clock_timestamp()+make_interval(mins=>$10)))
		RETURNING id,expires_at
	`, a.FacilityID, input.CaseID, candidate.personID, openingID, decision, originEndpoint, destinationEndpoint,
		a.StaffID, expiry, minutes).Scan(&offerID, &expiry)
	if err != nil {
		var pg *pgconn.PgError
		if errors.As(err, &pg) {
			switch {
			case pg.Code == "23P01" || pg.ConstraintName == "offer_one_enforcing_claim_per_person":
				return siteCommandResult{}, problem(http.StatusConflict, "resource_claimed")
			case pg.Code == "23514":
				return siteCommandResult{}, problem(http.StatusConflict, "offer_state_changed")
			}
		}
		return siteCommandResult{}, err
	}
	if departureID != "" {
		if _, err := tx.ExecContext(ctx, "UPDATE priority_departure SET offer_id=$3 WHERE (facility_id,id)=($1,$2)",
			a.FacilityID, departureID, offerID); err != nil {
			return siteCommandResult{}, err
		}
	}
	return siteCommandResult{target: offerID, body: map[string]any{
		"offerId": offerID, "caseId": input.CaseID, "openingId": openingID, "state": "open", "version": 1, "expiresAt": expiry,
	}}, nil
}

func readOfferReceipt(r *http.Request, tx *sql.Tx, a Actor, operation string) (Reply, error) {
	return readScopedCaseReceipt(r, tx, a, operation, operation)
}

func readScopedCaseReceipt(r *http.Request, tx *sql.Tx, a Actor, operation, grant string) (Reply, error) {
	reply, err := readSiteCommandReceiptWithGrant(r, tx, a, operation, grant)
	if err != nil {
		return Reply{}, err
	}
	var result struct {
		CaseID string `json:"caseId"`
	}
	if err := json.Unmarshal(reply.Body.(json.RawMessage), &result); err != nil {
		return Reply{}, err
	}
	if err := holdFundingCaseAccess(r.Context(), tx, a, "view_case", result.CaseID); err != nil {
		return Reply{}, err
	}
	return reply, nil
}

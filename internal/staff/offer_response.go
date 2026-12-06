package staff

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"net/http"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5/pgconn"
)

const respondOfferOperation = "record_offer_response"

type offerResponseInput struct {
	Decision      string `json:"decision"`
	RespondentRef string `json:"respondentRef"`
	AuthorityRef  string `json:"authorityRef"`
}

type offerRecord struct {
	ID        string    `json:"offerId"`
	CaseID    string    `json:"caseId"`
	OpeningID string    `json:"openingId"`
	State     string    `json:"state"`
	Version   int64     `json:"version"`
	ExpiresAt time.Time `json:"expiresAt"`

	eligibilityID string
	policyID      string
	permissionID  string
	originID      string
	destinationID string
}

func readOffer(ctx context.Context, tx *sql.Tx, a Actor, id string) (offerRecord, error) {
	var offer offerRecord
	if !fundingUUID.MatchString(id) {
		return offer, problem(http.StatusNotFound, "not_found")
	}
	err := tx.QueryRowContext(ctx, `
		SELECT o.id,o.case_id,o.opening_id,o.state,o.version,o.expires_at,
		       d.id,d.policy_id,d.permission_id,coalesce(origin.booking_observation_id,origin.id),dest.source_observation_id
		FROM offer o
		JOIN eligibility_decision d ON (d.facility_id,d.id)=(o.facility_id,o.eligibility_id)
		JOIN booking_endpoint origin ON (origin.facility_id,origin.id)=(o.facility_id,o.origin_endpoint_id)
		JOIN booking_endpoint dest ON (dest.facility_id,dest.id)=(o.facility_id,o.destination_endpoint_id)
		WHERE (o.facility_id,o.id)=($1,$2)
	`, a.FacilityID, id).Scan(&offer.ID, &offer.CaseID, &offer.OpeningID, &offer.State, &offer.Version,
		&offer.ExpiresAt, &offer.eligibilityID, &offer.policyID, &offer.permissionID, &offer.originID, &offer.destinationID)
	if errors.Is(err, sql.ErrNoRows) {
		return offer, problem(http.StatusNotFound, "not_found")
	}
	return offer, err
}

func offerDetail(r *http.Request, tx *sql.Tx, a Actor) (Reply, error) {
	ctx := r.Context()
	// Staff who can place offers or record responses can read the current offer.
	canRead, err := hasFacility(ctx, tx, a, respondOfferOperation)
	if err != nil {
		return Reply{}, err
	}
	if !canRead {
		if err := requireFacilityCommand(r, tx, a, createOfferOperation); err != nil {
			return Reply{}, err
		}
	}
	offer, err := readOffer(ctx, tx, a, strings.ToLower(r.PathValue("offer")))
	if err != nil {
		return Reply{}, err
	}
	if err := holdFundingCaseAccess(ctx, tx, a, "view_case", offer.CaseID); err != nil {
		return Reply{}, err
	}
	if err := auditAccess(r, tx, a, "offer", "allowed"); err != nil {
		return Reply{}, err
	}
	return Reply{Body: offer, Header: http.Header{"ETag": {strconv.Quote(strconv.FormatInt(offer.Version, 10))}}}, nil
}

func respondOffer(r *http.Request, tx *sql.Tx, a Actor) (Reply, error) {
	ctx := r.Context()
	if err := requireFacilityCommand(r, tx, a, respondOfferOperation); err != nil {
		return Reply{}, err
	}
	offer, err := readOffer(ctx, tx, a, strings.ToLower(r.PathValue("offer")))
	if err != nil {
		return Reply{}, err
	}
	if err := requireCase(ctx, tx, a, "view_case", offer.CaseID); err != nil {
		return Reply{}, err
	}
	expected, err := fundingExpectedVersion(r)
	if err != nil {
		return Reply{}, err
	}
	var input offerResponseInput
	if err := readCommandBody(r, &input); err != nil {
		return Reply{}, err
	}
	for _, ref := range []*string{&input.RespondentRef, &input.AuthorityRef} {
		*ref = strings.TrimSpace(*ref)
		if *ref == "" || len(*ref) > 512 || strings.ContainsRune(*ref, 0) {
			return Reply{}, problem(http.StatusUnprocessableEntity, "response_evidence_required")
		}
	}
	if input.Decision != "accepted" && input.Decision != "declined" {
		return Reply{}, problem(http.StatusUnprocessableEntity, "invalid_offer_response")
	}
	intent := struct {
		OfferID string
		Version int64
		Input   offerResponseInput
	}{offer.ID, expected, input}
	reply, err := runSiteCommand(r, tx, a, respondOfferOperation, "offer", intent, func() (siteCommandResult, error) {
		return recordOfferResponse(ctx, tx, a, offer, expected, input)
	})
	if err != nil {
		return Reply{}, err
	}
	// Returning a receipt still requires today's case access.
	if err := holdFundingCaseAccess(ctx, tx, a, "view_case", offer.CaseID); err != nil {
		return Reply{}, err
	}
	return reply, nil
}

func recordOfferResponse(ctx context.Context, tx *sql.Tx, a Actor, offer offerRecord, expected int64, input offerResponseInput) (siteCommandResult, error) {
	// Use the opening lock before the offer lock, as opening withdrawal does.
	var found bool
	if err := tx.QueryRowContext(ctx, "SELECT lock_offer_context($1,$2,$3)", offer.OpeningID, offer.CaseID, offer.originID).Scan(&found); err != nil {
		return siteCommandResult{}, err
	}
	if !found {
		return siteCommandResult{}, problem(http.StatusNotFound, "not_found")
	}
	if err := lockOfferCase(ctx, tx, a, offer.CaseID); err != nil {
		return siteCommandResult{}, err
	}
	if err := tx.QueryRowContext(ctx, `
		SELECT state,version FROM offer WHERE (facility_id,id)=($1,$2) FOR UPDATE
	`, a.FacilityID, offer.ID).Scan(&offer.State, &offer.Version); err != nil {
		return siteCommandResult{}, err
	}
	// Read the clock after taking the row lock. A competing expiry may have waited here too.
	var pastDeadline bool
	if err := tx.QueryRowContext(ctx, "SELECT $1::timestamptz<=clock_timestamp()", offer.ExpiresAt).Scan(&pastDeadline); err != nil {
		return siteCommandResult{}, err
	}
	if offer.State == "expired" || (offer.State == "open" && pastDeadline) {
		return siteCommandResult{}, problem(http.StatusConflict, "offer_expired")
	}
	if offer.Version != expected {
		return siteCommandResult{}, problem(http.StatusPreconditionFailed, "version_changed")
	}
	if offer.State != "open" {
		return siteCommandResult{}, problem(http.StatusConflict, "offer_closed")
	}

	var ownerID string
	if input.Decision == "accepted" {
		if err := requireEffectsOpen(a); err != nil {
			return siteCommandResult{}, err
		}
		var err error
		ownerID, err = recheckOffer(ctx, tx, a, offer)
		if err != nil {
			return siteCommandResult{}, err
		}
	}
	var responseID string
	err := tx.QueryRowContext(ctx, `
		INSERT INTO offer_response (facility_id,offer_id,decision,respondent_ref,authority_ref,witnessed_by_staff_id)
		VALUES ($1,$2,$3,$4,$5,$6) RETURNING id
	`, a.FacilityID, offer.ID, input.Decision, input.RespondentRef, input.AuthorityRef, a.StaffID).Scan(&responseID)
	if err != nil {
		return siteCommandResult{}, err
	}
	err = tx.QueryRowContext(ctx, `
		UPDATE offer SET state=$3,response_id=$4,version=version+1
		WHERE (facility_id,id)=($1,$2) AND expires_at>clock_timestamp() RETURNING version
	`, a.FacilityID, offer.ID, input.Decision, responseID).Scan(&offer.Version)
	if errors.Is(err, sql.ErrNoRows) {
		return siteCommandResult{}, problem(http.StatusConflict, "offer_expired")
	}
	if err != nil {
		var pg *pgconn.PgError
		if errors.As(err, &pg) && pg.Code == "23514" {
			return siteCommandResult{}, problem(http.StatusConflict, "offer_state_changed")
		}
		return siteCommandResult{}, err
	}
	result := siteCommandResult{target: offer.ID, body: map[string]any{
		"offerId": offer.ID, "caseId": offer.CaseID, "openingId": offer.OpeningID,
		"state": input.Decision, "version": offer.Version,
	}}
	if input.Decision == "accepted" {
		// The prepared move uses this offer's claims. No booking is sent from this command.
		var moveID string
		err := tx.QueryRowContext(ctx, `
			INSERT INTO booking_move (facility_id,offer_id,case_id,reconciliation_owner_staff_id)
			VALUES ($1,$2,$3,$4) RETURNING id
		`, a.FacilityID, offer.ID, offer.CaseID, ownerID).Scan(&moveID)
		if err != nil {
			return siteCommandResult{}, err
		}
		result.body["moveId"] = moveID
	}
	return result, nil
}

func recheckOffer(ctx context.Context, tx *sql.Tx, a Actor, offer offerRecord) (string, error) {
	changed := problem(http.StatusConflict, "offer_no_longer_eligible")
	policyID, policy, err := readCandidatePolicy(ctx, tx, a.FacilityID, offer.OpeningID)
	if err != nil {
		var expected requestError
		if errors.As(err, &expected) {
			return "", changed
		}
		return "", err
	}
	if policyID != offer.policyID {
		return "", changed
	}
	var version int64
	var ownerID string
	if err := tx.QueryRowContext(ctx, `
		SELECT version,owner_id FROM opening_review WHERE (facility_id,id)=($1,$2)
	`, a.FacilityID, offer.OpeningID).Scan(&version, &ownerID); err != nil {
		return "", err
	}
	// Ignore claims from this offer. The patient and both slots must still pass every other check.
	candidate, err := readOfferCandidate(ctx, tx, a, offer.OpeningID, version, offer.CaseID, policyID, policy, offer.ID)
	if err != nil {
		var expected requestError
		if errors.As(err, &expected) {
			return "", changed
		}
		return "", err
	}
	if len(candidate.blockers) > 0 || candidate.permissionID != offer.permissionID || candidate.originID == nil ||
		*candidate.originID != offer.originID || candidate.destinationID != offer.destinationID {
		return "", changed
	}
	var proof []byte
	if err := tx.QueryRowContext(ctx, `
		SELECT coalesce(jsonb_agg(evidence_id),'[]'::jsonb) FROM eligibility_evidence
		WHERE (facility_id,decision_id)=($1,$2)
	`, a.FacilityID, offer.eligibilityID).Scan(&proof); err != nil {
		return "", err
	}
	var pinned []string
	if err := json.Unmarshal(proof, &pinned); err != nil {
		return "", err
	}
	slices.Sort(pinned)
	slices.Sort(candidate.evidenceIDs)
	if !slices.Equal(pinned, candidate.evidenceIDs) {
		return "", changed
	}
	return ownerID, nil
}

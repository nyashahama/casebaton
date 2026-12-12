package offers

import (
	"context"
	"database/sql"
	"encoding/base64"
	"encoding/json"
	"errors"
	"net/http"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/nyashahama/casebaton/internal/staff/core"
)

const reviewCandidates = "review_opening_candidates"

var requirementName = regexp.MustCompile(`^[a-z][a-z0-9_]{0,39}$`)

type candidatePolicy struct {
	OfferWindowMinutes int                    `json:"-"`
	PriorityOrder      []string               `json:"priorityOrder"`
	Requirements       []candidateRequirement `json:"requirements"`
}

type candidateRequirement struct {
	Kind        string `json:"kind"`
	MaxAgeHours int    `json:"maxAgeHours"`
}

func (p candidatePolicy) valid() bool {
	if len(p.PriorityOrder) == 0 || len(p.PriorityOrder) > 32 || len(p.Requirements) > 32 {
		return false
	}
	priorities := make(map[string]bool)
	for _, tier := range p.PriorityOrder {
		if tier == "" || len(tier) > 80 || strings.TrimSpace(tier) != tier || strings.ContainsRune(tier, 0) || priorities[tier] {
			return false
		}
		priorities[tier] = true
	}
	kinds := make(map[string]bool)
	for _, requirement := range p.Requirements {
		if !requirementName.MatchString(requirement.Kind) || requirement.Kind == "funding" ||
			requirement.MaxAgeHours < 1 || requirement.MaxAgeHours > 8760 || kinds[requirement.Kind] {
			return false
		}
		kinds[requirement.Kind] = true
	}
	// A pilot site must name the checks that keep this list from becoming a clinical decision by default.
	return kinds["clinical"] && kinds["anaesthesia"] && kinds["resources"]
}

type candidateCursor struct {
	PolicyID       string    `json:"policyId"`
	OpeningID      string    `json:"openingId"`
	OpeningVersion int64     `json:"openingVersion"`
	Rank           int       `json:"rank"`
	WaitingSince   time.Time `json:"waitingSince"`
	CaseID         string    `json:"caseId"`
}

type openingCandidate struct {
	CaseID              string    `json:"caseId"`
	CaseLabel           string    `json:"caseLabel"`
	CaseVersion         int64     `json:"caseVersion"`
	OriginObservationID *string   `json:"originObservationId"`
	BookingID           *string   `json:"bookingId"`
	Priority            string    `json:"priority"`
	WaitingSince        time.Time `json:"waitingSince"`
	PermissionVersion   int       `json:"permissionVersion"`
	Eligible            bool      `json:"eligible"`
	Blockers            []string  `json:"blockers"`
	// Requests lists the unresolved evidence tasks already asked for this opening.
	Requests []OpeningRequest `json:"requests"`
}

type openingCandidates struct {
	OfferWindowMinutes       int                `json:"offerWindowMinutes,omitempty"`
	RequiredChecks           []string           `json:"requiredChecks"`
	OpeningID                string             `json:"openingId"`
	OpeningVersion           int64              `json:"openingVersion"`
	PolicyID                 string             `json:"policyId"`
	ServiceDate              string             `json:"serviceDate"`
	DestinationObservationID string             `json:"destinationObservationId"`
	UsableUntil              time.Time          `json:"usableUntil"`
	HoldReason               *string            `json:"holdReason"`
	OffersEnabled            bool               `json:"offersEnabled"`
	Items                    []openingCandidate `json:"items"`
	NextCursor               *string            `json:"nextCursor"`
}

func ListOpeningCandidates(r *http.Request, tx *sql.Tx, a core.Actor) (core.Reply, error) {
	if err := core.RequireFacilityCommand(r, tx, a, reviewCandidates); err != nil {
		return core.Reply{}, err
	}
	id := strings.ToLower(r.PathValue("opening"))
	if !core.UUIDPattern.MatchString(id) {
		return core.Reply{}, core.Problem(http.StatusNotFound, "not_found")
	}

	query := r.URL.Query()
	limit := 50
	if value := query.Get("limit"); value != "" {
		n, err := strconv.Atoi(value)
		if err != nil || n < 1 || n > 100 {
			return core.Reply{}, core.Problem(http.StatusBadRequest, "invalid_limit")
		}
		limit = n
	}
	var cursor candidateCursor
	var rank, waiting, caseID, openingVersion any
	if value := query.Get("cursor"); value != "" {
		if len(value) > 768 {
			return core.Reply{}, core.Problem(http.StatusBadRequest, "invalid_cursor")
		}
		data, err := base64.RawURLEncoding.DecodeString(value)
		if err != nil || json.Unmarshal(data, &cursor) != nil || cursor.OpeningID != id ||
			!core.UUIDPattern.MatchString(cursor.CaseID) || !core.UUIDPattern.MatchString(cursor.PolicyID) ||
			cursor.OpeningVersion < 1 || cursor.Rank < 1 || cursor.WaitingSince.IsZero() {
			return core.Reply{}, core.Problem(http.StatusBadRequest, "invalid_cursor")
		}
		rank, waiting, caseID, openingVersion = cursor.Rank, cursor.WaitingSince, cursor.CaseID, cursor.OpeningVersion
	}

	result := openingCandidates{OpeningID: id}
	policyID, policy, err := readCandidatePolicy(r.Context(), tx, a.FacilityID, id)
	if err != nil {
		return core.Reply{}, err
	}
	result.PolicyID = policyID
	result.OfferWindowMinutes = policy.OfferWindowMinutes
	result.RequiredChecks = []string{"funding"}
	for _, check := range policy.Requirements {
		if check.Kind != "funding" {
			result.RequiredChecks = append(result.RequiredChecks, check.Kind)
		}
	}
	if cursor.PolicyID != "" && cursor.PolicyID != result.PolicyID {
		return core.Reply{}, core.Problem(http.StatusConflict, "candidate_context_changed")
	}
	requirements, err := json.Marshal(policy.Requirements)
	if err != nil {
		return core.Reply{}, err
	}
	var rows []byte
	// Check that the policy and opening version still match while computing the page.
	err = tx.QueryRowContext(r.Context(), openingCandidatesSQL, a.FacilityID, id, a.StaffID, result.PolicyID,
		policy.PriorityOrder, requirements, openingVersion, nil, rank, waiting, caseID, limit+1).
		Scan(&result.OpeningVersion, &result.UsableUntil, &result.ServiceDate, &result.HoldReason, &result.OffersEnabled, &result.DestinationObservationID, &rows)
	if errors.Is(err, sql.ErrNoRows) {
		return core.Reply{}, core.Problem(http.StatusConflict, "candidate_context_changed")
	}
	if err != nil {
		return core.Reply{}, err
	}
	if err := json.Unmarshal(rows, &result.Items); err != nil {
		return core.Reply{}, err
	}
	for i := range result.Items {
		item := &result.Items[i]
		if item.Requests, err = ReadOpeningRequests(r.Context(), tx, a.FacilityID, id, item.CaseID); err != nil {
			return core.Reply{}, err
		}
	}
	if len(result.Items) > limit {
		result.Items = result.Items[:limit]
		last := result.Items[limit-1]
		lastRank := slices.Index(policy.PriorityOrder, last.Priority) + 1
		if lastRank == 0 {
			lastRank = len(policy.PriorityOrder) + 1
		}
		next, err := json.Marshal(candidateCursor{result.PolicyID, id, result.OpeningVersion, lastRank, last.WaitingSince, last.CaseID})
		if err != nil {
			return core.Reply{}, err
		}
		token := base64.RawURLEncoding.EncodeToString(next)
		result.NextCursor = &token
	}
	if err := core.AuditAccess(r, tx, a, "opening", "allowed"); err != nil {
		return core.Reply{}, err
	}
	return core.Reply{Body: result}, nil
}

func readCandidatePolicy(ctx context.Context, tx *sql.Tx, facilityID, id string) (string, candidatePolicy, error) {
	var policyID string
	var rules, window []byte
	err := tx.QueryRowContext(ctx, `
		SELECT coalesce(p.id::text,''),coalesce(p.rules->'candidateReview','null'::jsonb),p.rules->'offerWindowMinutes'
		FROM opening o LEFT JOIN site_control sc ON sc.facility_id=o.facility_id
		LEFT JOIN site_policy p ON (p.facility_id,p.id)=(sc.facility_id,sc.policy_id)
		WHERE (o.facility_id,o.id)=($1,$2)
	`, facilityID, id).Scan(&policyID, &rules, &window)
	if errors.Is(err, sql.ErrNoRows) {
		return "", candidatePolicy{}, core.Problem(http.StatusNotFound, "not_found")
	}
	if err != nil {
		return "", candidatePolicy{}, err
	}
	var policy candidatePolicy
	decoder := json.NewDecoder(strings.NewReader(string(rules)))
	decoder.DisallowUnknownFields()
	if decoder.Decode(&policy) != nil || !policy.valid() {
		return "", candidatePolicy{}, core.Problem(http.StatusUnprocessableEntity, "candidate_policy_required")
	}
	// A missing offer window still permits screening. Creation requires a valid window.
	var minutes int
	if json.Unmarshal(window, &minutes) == nil && minutes >= 1 && minutes <= 1440 {
		policy.OfferWindowMinutes = minutes
	}
	return policyID, policy, nil
}

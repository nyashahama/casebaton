package sources

import (
	"database/sql"
	"errors"
	"net/http"
	"strings"
	"time"

	"github.com/nyashahama/casebaton/internal/staff/core"
)

const sourceReview = "review_source_identity"
const SourceIssueOperation = "record_source_issue_action"
const IdentityReplacementOperation = "replace_source_identity"

func sourceReviewAccess(r *http.Request, tx *sql.Tx, a core.Actor, sourceID string) error {
	if !core.UUIDPattern.MatchString(sourceID) {
		return core.Problem(404, "not_found")
	}
	if err := core.RequireSource(r.Context(), tx, a, sourceReview, sourceID); err != nil {
		return err
	}
	var ownsSource bool
	err := tx.QueryRowContext(r.Context(), `
		SELECT source_reviewer_allowed($1,$2)
	`, sourceID, a.StaffID).Scan(&ownsSource)
	if err == nil && !ownsSource {
		return core.Problem(403, "not_permitted")
	}
	return err
}

type sourceIssueView struct {
	ID         string     `json:"issueId"`
	SessionID  string     `json:"sessionId"`
	ImportID   *string    `json:"importId"`
	BookingID  *string    `json:"bookingId"`
	Reason     string     `json:"reason"`
	OwnerID    string     `json:"ownerStaffId"`
	OpenedAt   time.Time  `json:"openedAt"`
	ResolvedAt *time.Time `json:"resolvedAt"`
	Record     *int       `json:"record"`
	Field      *string    `json:"field"`
	Version    int64      `json:"version"`
}

func ListSourceIssues(r *http.Request, tx *sql.Tx, a core.Actor) (core.Reply, error) {
	sourceID := strings.ToLower(r.PathValue("source"))
	if err := sourceReviewAccess(r, tx, a, sourceID); err != nil {
		return core.Reply{}, err
	}
	limit, opened, id, err := core.ReadPage(r)
	if err != nil {
		return core.Reply{}, err
	}
	rows, err := tx.QueryContext(r.Context(), `
		SELECT i.id,i.session_id,i.import_id,i.booking_id,i.reason,i.owner_id,i.opened_at,i.resolved_at,
		       batch.problem_record,batch.problem_field,i.version
		FROM source_issue i JOIN theatre_session s ON (s.facility_id,s.id)=(i.facility_id,i.session_id)
		LEFT JOIN roster_import batch ON (batch.facility_id,batch.id)=(i.facility_id,i.import_id)
		WHERE (i.facility_id,s.source_id,i.owner_id)=($1,$2,$3) AND i.resolved_at IS NULL
		  AND ($4::timestamptz IS NULL OR (i.opened_at,i.id)>($4,$5::uuid))
		ORDER BY i.opened_at,i.id LIMIT $6
	`, a.FacilityID, sourceID, a.StaffID, opened, id, limit+1)
	if err != nil {
		return core.Reply{}, err
	}
	defer rows.Close()
	items := []sourceIssueView{}
	for rows.Next() {
		var i sourceIssueView
		err := rows.Scan(&i.ID, &i.SessionID, &i.ImportID, &i.BookingID, &i.Reason, &i.OwnerID, &i.OpenedAt, &i.ResolvedAt,
			&i.Record, &i.Field, &i.Version)
		if err != nil {
			return core.Reply{}, err
		}
		items = append(items, i)
	}
	if err := rows.Err(); err != nil {
		return core.Reply{}, err
	}
	var next *string
	if len(items) > limit {
		items = items[:limit]
		next = core.NextTaskCursor(items[limit-1].OpenedAt, items[limit-1].ID)
	}
	if err := core.AuditAccess(r, tx, a, "source_issue", "allowed"); err != nil {
		return core.Reply{}, err
	}
	return core.Reply{Body: map[string]any{"items": items, "nextCursor": next}}, nil
}

type sourceIssueAction struct {
	Action       string `json:"action"`
	OwnerStaffID string `json:"ownerStaffId,omitempty"`
	SourceRef    string `json:"sourceRef"`
}

func RecordSourceIssueAction(r *http.Request, tx *sql.Tx, a core.Actor) (core.Reply, error) {
	sourceID := strings.ToLower(r.PathValue("source"))
	if err := sourceReviewAccess(r, tx, a, sourceID); err != nil {
		return core.Reply{}, err
	}
	issueID := strings.ToLower(r.PathValue("issue"))
	if !core.UUIDPattern.MatchString(issueID) {
		return core.Reply{}, core.Problem(404, "not_found")
	}
	version, err := core.ExpectedVersion(r)
	if err != nil {
		return core.Reply{}, err
	}
	var input sourceIssueAction
	if err := core.ReadCommandBody(r, &input); err != nil {
		return core.Reply{}, err
	}
	if !core.ValidKey(input.SourceRef) || (input.Action != "handover" && input.Action != "reconcile") ||
		(input.Action == "handover" && !core.UUIDPattern.MatchString(input.OwnerStaffID)) ||
		(input.Action == "reconcile" && input.OwnerStaffID != "") {
		return core.Reply{}, core.Problem(422, "invalid_source_issue_action")
	}
	intent := struct {
		SourceID string
		IssueID  string
		Version  int64
		Input    sourceIssueAction
	}{sourceID, issueID, version, input}
	return core.RunAuthorizedCommand(r, tx, a, SourceIssueOperation, "source_issue", intent, http.StatusOK, nil, func() (core.CommandResult, error) {
		return applySourceIssueAction(r, tx, a, sourceID, issueID, version, input)
	})
}

func applySourceIssueAction(r *http.Request, tx *sql.Tx, a core.Actor, sourceID, issueID string, version int64, input sourceIssueAction) (core.CommandResult, error) {
	ctx := r.Context()
	var sessionID string
	var clinicalCaseID *string
	err := tx.QueryRowContext(ctx, `
		SELECT i.session_id,CASE WHEN i.reason='booking_clinical_mismatch' THEN b.case_id END
		FROM source_issue i
		LEFT JOIN booking b ON (b.facility_id,b.id)=(i.facility_id,i.booking_id)
		JOIN theatre_session s ON (s.facility_id,s.id)=(i.facility_id,i.session_id)
		WHERE (i.facility_id,i.id,s.source_id)=($1,$2,$3)
	`, a.FacilityID, issueID, sourceID).Scan(&sessionID, &clinicalCaseID)
	if errors.Is(err, sql.ErrNoRows) {
		return core.CommandResult{}, core.Problem(404, "not_found")
	}
	if err != nil {
		return core.CommandResult{}, err
	}
	// A newer publication can reconcile a missing or invalid row. Pin it until the hold is released.
	if _, err := tx.ExecContext(ctx, "SELECT lock_import_session($1,$2)", a.FacilityID, sessionID); err != nil {
		return core.CommandResult{}, err
	}
	if input.Action == "reconcile" && clinicalCaseID != nil {
		if _, err := tx.ExecContext(ctx, `
			SELECT lock_readiness_source(namespace) FROM source_system WHERE (facility_id,id)=($1,$2)
		`, a.FacilityID, sourceID); err != nil {
			return core.CommandResult{}, err
		}
		if _, err := tx.ExecContext(ctx, "SELECT id FROM operative_case WHERE (facility_id,id)=($1,$2) FOR SHARE",
			a.FacilityID, *clinicalCaseID); err != nil {
			return core.CommandResult{}, err
		}
	}
	var current int64
	var owner string
	var resolved, corrected bool
	err = tx.QueryRowContext(ctx, `
		SELECT i.version,i.owner_id,i.resolved_at IS NOT NULL,coalesce((
			p.state='published' AND p.kind='full' AND active.active
			AND p.extracted_at >= i.opened_at AND p.id IS DISTINCT FROM i.import_id
			AND (previous.epoch_id IS DISTINCT FROM p.epoch_id OR p.revision>previous.revision)
			AND (i.booking_id IS NULL OR EXISTS (
				SELECT FROM booking b JOIN booking_observation ob ON (ob.facility_id,ob.id)=(b.facility_id,b.current_observation_id)
				WHERE (b.facility_id,b.id,ob.import_id)=(i.facility_id,i.booking_id,p.id)
				  AND (i.reason<>'booking_clinical_mismatch' OR matched_clinical_list_row(ob))
			))
			AND (i.reason<>'booking_clinical_mismatch' OR i.booking_id IS NOT NULL)
		),false)
		FROM source_issue i JOIN theatre_session s ON (s.facility_id,s.id)=(i.facility_id,i.session_id)
		LEFT JOIN roster_import p ON (p.facility_id,p.id)=(s.facility_id,s.published_import_id)
		LEFT JOIN source_epoch active ON (active.facility_id,active.id)=(p.facility_id,p.epoch_id)
		LEFT JOIN roster_import previous ON (previous.facility_id,previous.id)=(i.facility_id,i.import_id)
		WHERE (i.facility_id,i.id)=($1,$2) FOR UPDATE OF i
	`, a.FacilityID, issueID).Scan(&current, &owner, &resolved, &corrected)
	if err != nil {
		return core.CommandResult{}, err
	}
	if owner != a.StaffID {
		return core.CommandResult{}, core.Problem(404, "not_found")
	}
	if version != current {
		return core.CommandResult{}, core.Problem(412, "version_changed")
	}
	if resolved {
		return core.CommandResult{}, core.Problem(409, "source_issue_closed")
	}
	if input.Action == "handover" {
		owner = strings.ToLower(input.OwnerStaffID)
		next := core.Actor{FacilityID: a.FacilityID, StaffID: owner}
		if owner == a.StaffID {
			return core.CommandResult{}, core.Problem(422, "invalid_source_owner")
		}
		if err := sourceReviewAccess(r, tx, next, sourceID); err != nil {
			var refused core.RequestError
			if errors.As(err, &refused) {
				return core.CommandResult{}, core.Problem(422, "invalid_source_owner")
			}
			return core.CommandResult{}, err
		}
		err = tx.QueryRowContext(ctx, "UPDATE source_issue SET owner_id=$3 WHERE (facility_id,id)=($1,$2) RETURNING version",
			a.FacilityID, issueID, owner).Scan(&current)
	} else {
		if !corrected {
			return core.CommandResult{}, core.Problem(422, "verified_replacement_publication_required")
		}
		err = tx.QueryRowContext(ctx, `
			UPDATE source_issue SET resolved_at=clock_timestamp(),resolved_by=$3,resolution_ref=$4
			WHERE (facility_id,id)=($1,$2) RETURNING version
		`, a.FacilityID, issueID, a.StaffID, input.SourceRef).Scan(&current)
		resolved = true
	}
	return core.CommandResult{Target: sourceID, AuditRef: issueID, Body: map[string]any{
		"sourceId": sourceID, "issueId": issueID, "version": current, "ownerStaffId": owner, "resolved": resolved, "sourceRef": input.SourceRef,
	}}, err
}

type identityReplacement struct {
	EpochID     string       `json:"epochId"`
	ExternalKey string       `json:"externalKey"`
	SourceRef   string       `json:"sourceRef"`
	ObservedAt  core.Instant `json:"observedAt"`
}

func identityKind(value string) bool {
	return value == "patient" || value == "case" || value == "booking"
}

func SourceIdentityLink(r *http.Request, tx *sql.Tx, a core.Actor) (core.Reply, error) {
	sourceID := strings.ToLower(r.PathValue("source"))
	if err := sourceReviewAccess(r, tx, a, sourceID); err != nil {
		return core.Reply{}, err
	}
	var input struct {
		EpochID     string `json:"epochId"`
		Kind        string `json:"kind"`
		Issuer      string `json:"issuer"`
		ExternalKey string `json:"externalKey"`
	}
	if err := core.ReadCommandBody(r, &input); err != nil {
		return core.Reply{}, err
	}
	epoch, kind, issuer, key := input.EpochID, input.Kind, input.Issuer, input.ExternalKey
	if !core.UUIDPattern.MatchString(epoch) || !identityKind(kind) || !core.ValidKey(issuer) || !core.ValidKey(key) {
		return core.Reply{}, core.Problem(400, "invalid_identity_key")
	}
	var id, state string
	var target *string
	var revision int64
	err := tx.QueryRowContext(r.Context(), `
		SELECT e.id,r.state,coalesce(r.person_id,r.case_id,r.booking_id),r.revision
		FROM source_entity e
		JOIN source_epoch ep ON (ep.facility_id,ep.id)=(e.facility_id,e.epoch_id)
		JOIN identity_link_revision r ON (r.facility_id,r.entity_id)=(e.facility_id,e.id)
		WHERE (e.facility_id,ep.source_id,e.epoch_id,e.entity_kind,e.issuer,e.external_key)=($1,$2,$3,$4,$5,$6)
		ORDER BY r.revision DESC LIMIT 1
	`, a.FacilityID, sourceID, epoch, kind, issuer, key).Scan(&id, &state, &target, &revision)
	if errors.Is(err, sql.ErrNoRows) {
		return core.Reply{}, core.Problem(404, "not_found")
	}
	if err != nil {
		return core.Reply{}, err
	}
	if err := core.AuditRecordAccess(r, tx, a, "identity_link_revision", id, "allowed"); err != nil {
		return core.Reply{}, err
	}
	return core.Reply{Body: map[string]any{"entityId": id, "targetId": target, "revision": revision, "state": state}}, nil
}

func ReplaceSourceIdentity(r *http.Request, tx *sql.Tx, a core.Actor) (core.Reply, error) {
	sourceID := strings.ToLower(r.PathValue("source"))
	if err := sourceReviewAccess(r, tx, a, sourceID); err != nil {
		return core.Reply{}, err
	}
	entityID := strings.ToLower(r.PathValue("entity"))
	if !core.UUIDPattern.MatchString(entityID) {
		return core.Reply{}, core.Problem(404, "not_found")
	}
	version, err := core.ExpectedVersion(r)
	if err != nil {
		return core.Reply{}, err
	}
	var input identityReplacement
	if err := core.ReadCommandBody(r, &input); err != nil {
		return core.Reply{}, err
	}
	if !core.UUIDPattern.MatchString(input.EpochID) || !core.ValidKey(input.ExternalKey) || !core.ValidKey(input.SourceRef) || input.ObservedAt.IsZero() {
		return core.Reply{}, core.Problem(422, "invalid_identity_proof")
	}
	intent := struct {
		SourceID string
		EntityID string
		Version  int64
		Input    identityReplacement
	}{sourceID, entityID, version, input}
	return core.RunAuthorizedCommand(r, tx, a, IdentityReplacementOperation, "identity_link_revision", intent, http.StatusOK, nil, func() (core.CommandResult, error) {
		return applyIdentityReplacement(r, tx, a, sourceID, entityID, version, input)
	})
}

func applyIdentityReplacement(r *http.Request, tx *sql.Tx, a core.Actor, sourceID, entityID string, version int64, input identityReplacement) (core.CommandResult, error) {
	ctx := r.Context()
	var locked bool
	if err := tx.QueryRowContext(ctx, "SELECT lock_source_identity($1,$2,$3)", sourceID, entityID, input.EpochID).Scan(&locked); err != nil {
		return core.CommandResult{}, err
	}
	if !locked {
		return core.CommandResult{}, core.Problem(404, "identity_or_epoch_not_found")
	}
	var prior int64
	var kind, issuer, state string
	var target *string
	var fresh bool
	err := tx.QueryRowContext(ctx, `
		SELECT r.revision,e.entity_kind,e.issuer,r.state,coalesce(r.person_id,r.case_id,r.booking_id),
		       $3::timestamptz<=clock_timestamp() AND coalesce($3::timestamptz+s.list_max_age>clock_timestamp(),false)
		FROM source_entity e JOIN identity_link_revision r ON (r.facility_id,r.entity_id)=(e.facility_id,e.id)
		JOIN source_system s ON (s.facility_id,s.id)=(e.facility_id,$4)
		WHERE (e.facility_id,e.id)=($1,$2) ORDER BY r.revision DESC LIMIT 1
	`, a.FacilityID, entityID, input.ObservedAt.Time, sourceID).Scan(&prior, &kind, &issuer, &state, &target, &fresh)
	if errors.Is(err, sql.ErrNoRows) {
		return core.CommandResult{}, core.Problem(404, "not_found")
	}
	if err != nil {
		return core.CommandResult{}, err
	}
	if prior != version {
		return core.CommandResult{}, core.Problem(412, "version_changed")
	}
	if !fresh || state != "verified" || target == nil {
		return core.CommandResult{}, core.Problem(422, "verified_identity_proof_required")
	}
	var replacement string
	err = tx.QueryRowContext(ctx, `
		INSERT INTO source_entity (facility_id,epoch_id,entity_kind,issuer,external_key)
		VALUES ($1,$2,$3,$4,$5) ON CONFLICT (facility_id,epoch_id,entity_kind,issuer,external_key) DO NOTHING RETURNING id
	`, a.FacilityID, input.EpochID, kind, issuer, input.ExternalKey).Scan(&replacement)
	if errors.Is(err, sql.ErrNoRows) {
		return core.CommandResult{}, core.Problem(409, "replacement_key_already_exists")
	}
	if err != nil {
		return core.CommandResult{}, err
	}
	_, err = tx.ExecContext(ctx, `
		WITH proof AS (
			INSERT INTO source_observation (facility_id,epoch_id,observation_kind,source_locator,observed_at,observed_by)
			VALUES ($1,$2,'identity_review',$3,$4,$5) RETURNING id
		)
		INSERT INTO identity_link_revision (facility_id,entity_id,entity_kind,revision,state,person_id,case_id,booking_id,source_observation_id,verified_by)
		SELECT $1::uuid,$6::uuid,$7::text,$8::bigint,'retracted',NULL,NULL,NULL,proof.id,$5::uuid FROM proof
		UNION ALL
		SELECT $1::uuid,$9::uuid,$7::text,1,'verified',CASE WHEN $7='patient' THEN $10::uuid END,
		       CASE WHEN $7='case' THEN $10::uuid END,CASE WHEN $7='booking' THEN $10::uuid END,proof.id,$5 FROM proof
	`, a.FacilityID, input.EpochID, input.SourceRef, input.ObservedAt.Time, a.StaffID, entityID, kind, prior+1, replacement, *target)
	return core.CommandResult{Target: sourceID, AuditRef: replacement, Body: map[string]any{
		"sourceId": sourceID, "entityId": replacement, "targetId": *target, "previousEntityId": entityID,
		"previousRevision": prior + 1, "revision": 1, "state": "verified",
	}}, err
}

func SourceReviewReceipt(r *http.Request, tx *sql.Tx, a core.Actor, operation string) (core.Reply, error) {
	return core.ReadAuthorizedReceipt(r, tx, a, operation, func(sourceID string) error {
		return sourceReviewAccess(r, tx, a, sourceID)
	})
}

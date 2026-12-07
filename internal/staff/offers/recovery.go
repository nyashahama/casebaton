package offers

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/nyashahama/casebaton/internal/staff/core"
)

const ManageRecovery = "manage_recovery"
const ScanRecoveryOperation = "scan_recovery"
const ResolveRecoveryOperation = "resolve_recovery_review"
const ReleaseRecoveryOperation = "release_recovery"

func requireRecoveryManager(r *http.Request, tx *sql.Tx, a core.Actor) error {
	return core.RequireFacilityCommand(r, tx, a, ManageRecovery)
}

func RecoveryDetail(r *http.Request, tx *sql.Tx, a core.Actor) (core.Reply, error) {
	if err := requireRecoveryManager(r, tx, a); err != nil {
		return core.Reply{}, err
	}
	var reviews json.RawMessage
	err := tx.QueryRowContext(r.Context(), `
		SELECT coalesce(jsonb_agg(jsonb_build_object('reviewId',id,'kind',effect_kind,
		    'effectKey',possible_effect_key,'version',version,'resolved',reconciled_at IS NOT NULL)
		    ORDER BY effect_kind,possible_effect_key),'[]'::jsonb)
		FROM recovery_review WHERE (facility_id,generation)=($1,$2)
	`, a.FacilityID, a.RecoveryGeneration).Scan(&reviews)
	if err != nil {
		return core.Reply{}, err
	}
	if err := core.AuditAccess(r, tx, a, "recovery", "allowed"); err != nil {
		return core.Reply{}, err
	}
	return core.Reply{Header: http.Header{"ETag": {strconv.Quote(strconv.FormatInt(a.RecoveryGeneration, 10))}},
		Body: map[string]any{"generation": a.RecoveryGeneration, "effectsFenced": a.EffectsFenced, "reviews": reviews}}, nil
}

func recoveryVersion(r *http.Request, a core.Actor) error {
	version, err := core.ExpectedVersion(r)
	if err != nil {
		return err
	}
	if version != a.RecoveryGeneration {
		return core.Problem(http.StatusPreconditionFailed, "generation_changed")
	}
	if version == 1 {
		return core.Problem(http.StatusConflict, "recovery_not_active")
	}
	return nil
}

func (e Effects) ScanRecovery(r *http.Request, tx *sql.Tx, a core.Actor) (core.Reply, error) {
	if err := requireRecoveryManager(r, tx, a); err != nil {
		return core.Reply{}, err
	}
	if err := recoveryVersion(r, a); err != nil {
		return core.Reply{}, err
	}
	var input struct {
		CommonPoint time.Time `json:"commonPoint"`
	}
	if err := core.ReadCommandBody(r, &input); err != nil {
		return core.Reply{}, err
	}
	input.CommonPoint = input.CommonPoint.UTC().Truncate(time.Microsecond)
	if input.CommonPoint.IsZero() || input.CommonPoint.Year() < 1 || input.CommonPoint.After(time.Now()) {
		return core.Reply{}, core.Problem(http.StatusUnprocessableEntity, "common_point_required")
	}
	intent := struct {
		Generation int64
		Common     time.Time
	}{a.RecoveryGeneration, input.CommonPoint}
	return core.RunCommandWithGrant(r, tx, a, ScanRecoveryOperation, ManageRecovery, "recovery", intent, func() (core.CommandResult, error) {
		ctx := r.Context()
		_, err := tx.ExecContext(ctx, `
			INSERT INTO recovery_gate (facility_id,generation,common_point,opened_by)
			VALUES ($1,$2,$3,$4) ON CONFLICT (facility_id,generation) DO NOTHING
		`, a.FacilityID, a.RecoveryGeneration, input.CommonPoint, a.StaffID)
		if err != nil {
			return core.CommandResult{}, err
		}
		common, err := lockRecoveryGate(ctx, tx, a)
		if err != nil {
			return core.CommandResult{}, err
		}
		if !common.Equal(input.CommonPoint) {
			return core.CommandResult{}, core.Problem(http.StatusConflict, "common_point_changed")
		}
		pending, err := e.syncRecoveryMarkers(ctx, tx, a, common)
		return core.CommandResult{Target: strconv.FormatInt(a.RecoveryGeneration, 10),
			Body: map[string]any{"generation": a.RecoveryGeneration, "pendingReviews": pending}}, err
	})
}

func lockRecoveryGate(ctx context.Context, tx *sql.Tx, a core.Actor) (time.Time, error) {
	var common time.Time
	var released bool
	err := tx.QueryRowContext(ctx, `
		SELECT common_point,released_at IS NOT NULL FROM recovery_gate
		WHERE (facility_id,generation)=($1,$2) FOR UPDATE
	`, a.FacilityID, a.RecoveryGeneration).Scan(&common, &released)
	if errors.Is(err, sql.ErrNoRows) {
		return common, core.Problem(http.StatusConflict, "recovery_scan_required")
	}
	if err == nil && released {
		return common, core.Problem(http.StatusConflict, "recovery_already_released")
	}
	return common, err
}

func (e Effects) syncRecoveryMarkers(ctx context.Context, tx *sql.Tx, a core.Actor, common time.Time) (int, error) {
	journal, ok := e.Journal.(recoveryJournal)
	if !ok {
		return 0, core.Problem(http.StatusServiceUnavailable, "recovery_journal_unavailable")
	}
	markers, err := journal.markers(ctx, a.FacilityID)
	if err != nil {
		return 0, core.Problem(http.StatusServiceUnavailable, "recovery_journal_unavailable")
	}
	for _, marker := range markers {
		// A marker from before the common point still needs review if its local record is missing.
		_, err := tx.ExecContext(ctx, `
			INSERT INTO recovery_review (facility_id,generation,common_point,possible_effect_key,effect_kind,owner_id,external_marker_ref)
			SELECT $1::uuid,$2::bigint,$3::timestamptz,$4::text,$5::text,$6::uuid,$7::text
			WHERE $8::timestamptz >= $3::timestamptz OR NOT EXISTS (
				SELECT FROM effect_marker_reference WHERE (facility_id,effect_key,effect_kind)=($1,$4::uuid,$5)
			)
			ON CONFLICT (facility_id,generation,effect_kind,possible_effect_key) DO NOTHING
		`, a.FacilityID, a.RecoveryGeneration, common, marker.key, marker.kind, a.StaffID, marker.reference, marker.createdAt)
		if err != nil {
			return 0, err
		}
	}
	generation, err := StaffGeneration(ctx, e.Journal)
	if err != nil {
		return 0, err
	}
	if generation != a.RecoveryGeneration {
		return 0, core.Problem(http.StatusPreconditionFailed, "generation_changed")
	}
	var pending int
	err = tx.QueryRowContext(ctx, `
		SELECT count(*) FROM recovery_review WHERE (facility_id,generation)=($1,$2) AND reconciled_at IS NULL
	`, a.FacilityID, a.RecoveryGeneration).Scan(&pending)
	return pending, err
}

func ResolveRecovery(r *http.Request, tx *sql.Tx, a core.Actor) (core.Reply, error) {
	if err := requireRecoveryManager(r, tx, a); err != nil {
		return core.Reply{}, err
	}
	id := strings.ToLower(r.PathValue("review"))
	if !core.UUIDPattern.MatchString(id) {
		return core.Reply{}, core.Problem(http.StatusNotFound, "not_found")
	}
	version, err := core.ExpectedVersion(r)
	if err != nil {
		return core.Reply{}, err
	}
	var input struct {
		DispositionRef string `json:"dispositionRef"`
	}
	if err := core.ReadCommandBody(r, &input); err != nil {
		return core.Reply{}, err
	}
	input.DispositionRef = strings.TrimSpace(input.DispositionRef)
	if !core.ValidReference(input.DispositionRef) {
		return core.Reply{}, core.Problem(http.StatusUnprocessableEntity, "disposition_reference_required")
	}
	intent := struct {
		ReviewID, Disposition string
		Version, Generation   int64
	}{id, input.DispositionRef, version, a.RecoveryGeneration}
	return core.RunCommandWithGrant(r, tx, a, ResolveRecoveryOperation, ManageRecovery, "recovery", intent, func() (core.CommandResult, error) {
		ctx := r.Context()
		if _, err := lockRecoveryGate(ctx, tx, a); err != nil {
			return core.CommandResult{}, err
		}
		var existing int64
		err := tx.QueryRowContext(ctx, `
			SELECT version FROM recovery_review WHERE (facility_id,generation,id)=($1,$2,$3) FOR UPDATE
		`, a.FacilityID, a.RecoveryGeneration, id).Scan(&existing)
		if errors.Is(err, sql.ErrNoRows) {
			return core.CommandResult{}, core.Problem(http.StatusNotFound, "not_found")
		}
		if err != nil {
			return core.CommandResult{}, err
		}
		if existing != version {
			return core.CommandResult{}, core.Problem(http.StatusPreconditionFailed, "version_changed")
		}
		if existing != 1 {
			return core.CommandResult{}, core.Problem(http.StatusConflict, "review_already_resolved")
		}
		_, err = tx.ExecContext(ctx, `
			UPDATE recovery_review SET disposition_ref=$4,reconciled_at=clock_timestamp(),version=version+1
			WHERE (facility_id,generation,id)=($1,$2,$3)
		`, a.FacilityID, a.RecoveryGeneration, id, input.DispositionRef)
		return core.CommandResult{Target: id, Body: map[string]any{"reviewId": id, "version": 2, "resolved": true}}, err
	})
}

func (e Effects) ReleaseRecovery(r *http.Request, tx *sql.Tx, a core.Actor) (core.Reply, error) {
	if err := requireRecoveryManager(r, tx, a); err != nil {
		return core.Reply{}, err
	}
	if err := recoveryVersion(r, a); err != nil {
		return core.Reply{}, err
	}
	var input struct {
		SourceReviewRef string `json:"sourceReviewRef"`
	}
	if err := core.ReadCommandBody(r, &input); err != nil {
		return core.Reply{}, err
	}
	input.SourceReviewRef = strings.TrimSpace(input.SourceReviewRef)
	if !core.ValidReference(input.SourceReviewRef) {
		return core.Reply{}, core.Problem(http.StatusUnprocessableEntity, "source_review_required")
	}
	intent := struct {
		Generation int64
		Reference  string
	}{a.RecoveryGeneration, input.SourceReviewRef}
	return core.RunCommandWithGrant(r, tx, a, ReleaseRecoveryOperation, ManageRecovery, "recovery", intent, func() (core.CommandResult, error) {
		ctx := r.Context()
		common, err := lockRecoveryGate(ctx, tx, a)
		if err != nil {
			return core.CommandResult{}, err
		}
		pending, err := e.syncRecoveryMarkers(ctx, tx, a, common)
		if err != nil {
			return core.CommandResult{}, err
		}
		if pending > 0 {
			return core.CommandResult{}, core.Problem(http.StatusConflict, "recovery_reviews_pending")
		}
		// Close prior intents before new staff sessions can create another possible effect.
		var oldIntents bool
		err = tx.QueryRowContext(ctx, `
			SELECT EXISTS (SELECT FROM offer WHERE facility_id=$1 AND state='open')
			    OR EXISTS (SELECT FROM booking_move WHERE facility_id=$1 AND state IN ('prepared','submitted','unknown','conflict'))
			    OR EXISTS (SELECT FROM contact_attempt a WHERE a.facility_id=$1 AND NOT EXISTS (
				SELECT FROM contact_outcome o WHERE (o.facility_id,o.attempt_id)=(a.facility_id,a.id)))
		`, a.FacilityID).Scan(&oldIntents)
		if err != nil {
			return core.CommandResult{}, err
		}
		if oldIntents {
			return core.CommandResult{}, core.Problem(http.StatusConflict, "recovery_intents_pending")
		}
		_, err = tx.ExecContext(ctx, `
			UPDATE recovery_gate SET released_at=clock_timestamp(),released_by=$3,source_review_ref=$4
			WHERE (facility_id,generation)=($1,$2)
		`, a.FacilityID, a.RecoveryGeneration, a.StaffID, input.SourceReviewRef)
		return core.CommandResult{Target: strconv.FormatInt(a.RecoveryGeneration, 10),
			Body: map[string]any{"generation": a.RecoveryGeneration, "effectsFenced": false}}, err
	})
}

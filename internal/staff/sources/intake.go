package sources

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"net/http"
	"strings"

	"github.com/nyashahama/casebaton/internal/staff/core"
)

const (
	RegisterIntakeSessionOperation    = "register_intake_session"
	RegisterIntakeCaseOperation       = "register_intake_case"
	linkExistingIntakeIdentity        = "link_existing_intake_identity"
	RecordWaitingObservationOperation = "record_waiting_observation"
	RegisterBookingIdentityOperation  = "register_booking_identity"
)

type intakeProof struct {
	EpochID    string       `json:"epochId"`
	Reference  string       `json:"reference"`
	ObservedAt core.Instant `json:"observedAt"`
}

func (p *intakeProof) valid() bool {
	p.EpochID = strings.ToLower(p.EpochID)
	return core.UUIDPattern.MatchString(p.EpochID) && outcomeSourceReference.MatchString(p.Reference) && !p.ObservedAt.IsZero()
}

func intakeSourceAccess(r *http.Request, tx *sql.Tx, a core.Actor, operation string) (string, error) {
	id := strings.ToLower(r.PathValue("source"))
	if !core.UUIDPattern.MatchString(id) {
		return "", core.Problem(http.StatusNotFound, "not_found")
	}
	return id, core.RequireSource(r.Context(), tx, a, operation, id)
}

type intakeWrite struct {
	actor                    core.Actor
	source, namespace, proof string
	epoch                    string
}

func beginIntakeWrite(ctx context.Context, tx *sql.Tx, a core.Actor, source, operation string, proof intakeProof) (intakeWrite, error) {
	w := intakeWrite{actor: a, source: source, epoch: proof.EpochID}
	if _, err := tx.ExecContext(ctx, "SELECT require_site_action($1,'import')", a.FacilityID); err != nil {
		if core.IsSQLState(err, "23514") {
			return w, core.Problem(http.StatusConflict, "imports_paused")
		}
		return w, err
	}
	// Serialise intake's absence checks across sources at this site. Roster and identity
	// review also take row locks for the exact linked keys they use.
	if _, err := tx.ExecContext(ctx, "SELECT pg_advisory_xact_lock(hashtextextended($1,112))", a.FacilityID); err != nil {
		return w, err
	}
	var fresh bool
	err := tx.QueryRowContext(ctx, "SELECT * FROM lock_intake_source($1,$2,$3)", source, proof.EpochID,
		proof.ObservedAt.Time).Scan(&w.namespace, &fresh)
	if errors.Is(err, sql.ErrNoRows) {
		return w, core.Problem(http.StatusConflict, "source_epoch_unavailable")
	}
	if err != nil {
		return w, err
	}
	if !fresh {
		return w, core.Problem(http.StatusUnprocessableEntity, "source_observation_not_current")
	}
	err = tx.QueryRowContext(ctx, `
		INSERT INTO source_observation (facility_id,epoch_id,observation_kind,source_locator,observed_at,observed_by)
		VALUES ($1,$2,$3,$4,$5,$6) RETURNING id
	`, a.FacilityID, proof.EpochID, operation, proof.Reference, proof.ObservedAt.Time, a.StaffID).Scan(&w.proof)
	return w, err
}

func (w intakeWrite) result(target string) core.CommandResult {
	return core.CommandResult{Target: target, AuditRef: target, Body: map[string]any{
		"sourceId": w.source, "epochId": w.epoch, "sourceObservationId": w.proof,
	}}
}

func (w intakeWrite) lockLinks(ctx context.Context, tx *sql.Tx, patientIssuer, patient, caseRef, booking string) error {
	keys, err := json.Marshal([]importRow{{Issuer: patientIssuer, Person: patient, Case: caseRef, Booking: booking}})
	if err != nil {
		return err
	}
	_, err = tx.ExecContext(ctx, "SELECT lock_import_links($1,$2,$3,$4::jsonb)", w.actor.FacilityID, w.epoch, w.namespace, keys)
	return err
}

// A disputed, retracted or reserved key is occupied even when it has no usable target.
func (w intakeWrite) findLink(ctx context.Context, tx *sql.Tx, kind, issuer, key string) (exists bool, target *string, err error) {
	err = tx.QueryRowContext(ctx, `
		SELECT coalesce(r.person_id,r.case_id,r.booking_id)
		FROM source_entity e LEFT JOIN LATERAL (
		    SELECT person_id,case_id,booking_id FROM identity_link_revision
		    WHERE (facility_id,entity_id)=(e.facility_id,e.id) ORDER BY revision DESC LIMIT 1
		) r ON true
		WHERE (e.facility_id,e.epoch_id,e.entity_kind,e.issuer,e.external_key)=($1,$2,$3,$4,$5)
	`, w.actor.FacilityID, w.epoch, kind, issuer, key).Scan(&target)
	if errors.Is(err, sql.ErrNoRows) {
		return false, nil, nil
	}
	return err == nil, target, err
}

func (w intakeWrite) linkNew(ctx context.Context, tx *sql.Tx, kind, issuer, key, target string) error {
	var id string
	err := tx.QueryRowContext(ctx, `
		INSERT INTO source_entity (facility_id,epoch_id,entity_kind,issuer,external_key) VALUES ($1,$2,$3,$4,$5)
		ON CONFLICT (facility_id,epoch_id,entity_kind,issuer,external_key) DO NOTHING RETURNING id
	`, w.actor.FacilityID, w.epoch, kind, issuer, key).Scan(&id)
	if errors.Is(err, sql.ErrNoRows) {
		return core.Problem(http.StatusConflict, "identity_conflict")
	}
	if err != nil {
		return err
	}
	_, err = tx.ExecContext(ctx, `
		INSERT INTO identity_link_revision (facility_id,entity_id,entity_kind,revision,state,
		    person_id,case_id,booking_id,source_observation_id,verified_by)
		VALUES ($1,$2,$3,1,'verified',CASE WHEN $3='patient' THEN $4::uuid END,
		    CASE WHEN $3='case' THEN $4::uuid END,CASE WHEN $3='booking' THEN $4::uuid END,$5,$6)
	`, w.actor.FacilityID, id, kind, target, w.proof, w.actor.StaffID)
	return err
}

type intakeSessionInput struct {
	intakeProof
	SessionRef string       `json:"sessionRef"`
	RoomRef    string       `json:"roomRef"`
	SurgeonRef string       `json:"surgeonRef"`
	StartsAt   core.Instant `json:"startsAt"`
	EndsAt     core.Instant `json:"endsAt"`
}

func RegisterIntakeSession(r *http.Request, tx *sql.Tx, a core.Actor) (core.Reply, error) {
	source, err := intakeSourceAccess(r, tx, a, RegisterIntakeSessionOperation)
	if err != nil {
		return core.Reply{}, err
	}
	var in intakeSessionInput
	if err := core.ReadCommandBody(r, &in); err != nil {
		return core.Reply{}, err
	}
	if !in.intakeProof.valid() || !core.ValidKey(in.SessionRef) || !core.ValidKey(in.RoomRef) || !core.ValidKey(in.SurgeonRef) ||
		in.StartsAt.IsZero() || !in.StartsAt.Before(in.EndsAt.Time) {
		return core.Reply{}, core.Problem(http.StatusUnprocessableEntity, "invalid_intake_session")
	}
	intent := struct {
		Source string
		Input  intakeSessionInput
	}{source, in}
	return core.RunAuthorizedCommand(r, tx, a, RegisterIntakeSessionOperation, "theatre_session", intent, http.StatusCreated, nil, func() (core.CommandResult, error) {
		return saveIntakeSession(r.Context(), tx, a, source, in)
	})
}

func saveIntakeSession(ctx context.Context, tx *sql.Tx, a core.Actor, source string, in intakeSessionInput) (core.CommandResult, error) {
	w, err := beginIntakeWrite(ctx, tx, a, source, RegisterIntakeSessionOperation, in.intakeProof)
	if err != nil {
		return core.CommandResult{}, err
	}
	var room, surgeon string
	err = tx.QueryRowContext(ctx, `
		SELECT room.id,surgeon.id FROM facility_resource room JOIN facility_resource surgeon USING(facility_id)
		WHERE (room.facility_id,room.resource_kind,room.source_ref)=($1,'room',$2)
		  AND (surgeon.resource_kind,surgeon.source_ref)=('surgeon',$3)
	`, a.FacilityID, in.RoomRef, in.SurgeonRef).Scan(&room, &surgeon)
	if errors.Is(err, sql.ErrNoRows) {
		return core.CommandResult{}, core.Problem(http.StatusUnprocessableEntity, "unknown_session_resource")
	}
	if err != nil {
		return core.CommandResult{}, err
	}
	var id string
	err = tx.QueryRowContext(ctx, `
		INSERT INTO theatre_session (facility_id,source_id,session_ref,room_id,surgeon_id,slot,registration_observation_id)
		SELECT $1,$2,$3,$4,$5,tstzrange($6,$7,'[)'),$8
		WHERE NOT EXISTS (
		    SELECT FROM theatre_session WHERE facility_id=$1 AND slot && tstzrange($6,$7,'[)')
		    AND (room_id=$4 OR surgeon_id=$5)
		)
		ON CONFLICT (facility_id,source_id,session_ref) DO NOTHING RETURNING id
	`, a.FacilityID, source, in.SessionRef, room, surgeon, in.StartsAt.Time, in.EndsAt.Time, w.proof).Scan(&id)
	if errors.Is(err, sql.ErrNoRows) {
		return core.CommandResult{}, core.Problem(http.StatusConflict, "session_conflict")
	}
	if err != nil {
		return core.CommandResult{}, err
	}
	result := w.result(id)
	result.Body["sessionId"], result.Body["sessionRef"] = id, in.SessionRef
	return result, nil
}

func ReadIntakeReceipt(r *http.Request, tx *sql.Tx, a core.Actor, operation string) (core.Reply, error) {
	var target string
	reply, err := core.ReadAuthorizedReceipt(r, tx, a, operation, func(id string) error {
		target = id
		return nil
	})
	if err != nil {
		return core.Reply{}, err
	}
	var body struct {
		SourceID               string `json:"sourceId"`
		LinkedExistingIdentity bool   `json:"linkedExistingIdentity"`
	}
	if err := json.Unmarshal(reply.Body.(json.RawMessage), &body); err != nil {
		return core.Reply{}, err
	}
	if err := core.RequireSource(r.Context(), tx, a, operation, body.SourceID); err != nil {
		return core.Reply{}, err
	}
	if operation != RegisterIntakeSessionOperation {
		if err := core.HoldCaseAccess(r.Context(), tx, a, "view_case", target); err != nil {
			return core.Reply{}, err
		}
	}
	if operation == RegisterIntakeCaseOperation {
		if err := core.RequireFacilityCommand(r, tx, a, "view_case"); err != nil {
			return core.Reply{}, err
		}
		if body.LinkedExistingIdentity {
			if err := core.RequireSource(r.Context(), tx, a, linkExistingIntakeIdentity, body.SourceID); err != nil {
				return core.Reply{}, err
			}
		}
	}
	return reply, nil
}

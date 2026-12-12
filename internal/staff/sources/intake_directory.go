package sources

import (
	"database/sql"
	"encoding/json"
	"errors"
	"net/http"
	"strings"
	"time"

	"github.com/nyashahama/casebaton/internal/staff/core"
)

func IntakeOptions(r *http.Request, tx *sql.Tx, a core.Actor) (core.Reply, error) {
	source := strings.ToLower(r.PathValue("source"))
	if !core.UUIDPattern.MatchString(source) {
		return core.Reply{}, core.Problem(http.StatusNotFound, "not_found")
	}
	ctx := r.Context()
	sessionAllowed, err := core.Allowed(ctx, tx, a, RegisterIntakeSessionOperation, "source", source)
	if err != nil {
		return core.Reply{}, err
	}
	caseAllowed, err := core.Allowed(ctx, tx, a, RegisterIntakeCaseOperation, "source", source)
	if err != nil {
		return core.Reply{}, err
	}
	if caseAllowed {
		caseAllowed, err = core.HasFacility(ctx, tx, a, "view_case")
		if err != nil {
			return core.Reply{}, err
		}
	}
	waitingAllowed, err := core.Allowed(ctx, tx, a, RecordWaitingObservationOperation, "source", source)
	if err != nil {
		return core.Reply{}, err
	}
	bookingAllowed, err := core.Allowed(ctx, tx, a, RegisterBookingIdentityOperation, "source", source)
	if err != nil {
		return core.Reply{}, err
	}
	if !sessionAllowed && !caseAllowed && !waitingAllowed && !bookingAllowed {
		return core.Reply{}, core.Problem(http.StatusForbidden, "not_permitted")
	}

	var startsAt, endsAt *time.Time
	query := r.URL.Query()
	if query.Has("startsAt") || query.Has("endsAt") {
		if !sessionAllowed {
			return core.Reply{}, core.Problem(http.StatusForbidden, "not_permitted")
		}
		start, startErr := core.ParseInstant(query.Get("startsAt"))
		end, endErr := core.ParseInstant(query.Get("endsAt"))
		if len(query["startsAt"]) != 1 || len(query["endsAt"]) != 1 || startErr != nil || endErr != nil || !start.Before(end) {
			return core.Reply{}, core.Problem(http.StatusBadRequest, "invalid_session_window")
		}
		startsAt, endsAt = &start, &end
	}

	var result json.RawMessage
	var importsEnabled, sourceReady bool
	err = tx.QueryRowContext(ctx, intakeOptionsSQL, a.FacilityID, source, a.StaffID, sessionAllowed, caseAllowed, startsAt, endsAt, waitingAllowed, bookingAllowed).
		Scan(&importsEnabled, &sourceReady, &result)
	switch {
	case errors.Is(err, sql.ErrNoRows):
		return core.Reply{}, core.Problem(http.StatusNotFound, "not_found")
	case err != nil:
		return core.Reply{}, err
	case !importsEnabled:
		return core.Reply{}, core.Problem(http.StatusConflict, "imports_paused")
	case !sourceReady:
		return core.Reply{}, core.Problem(http.StatusConflict, "source_epoch_unavailable")
	}
	if err := core.AuditAccess(r, tx, a, "intake_options", "allowed"); err != nil {
		return core.Reply{}, err
	}
	return core.Reply{Body: result}, nil
}

const intakeOptionsSQL = `
	WITH configured AS (
		SELECT r.resource_kind,r.source_ref FROM facility_resource r
		WHERE $4::boolean AND r.facility_id=$1 AND r.resource_kind IN ('room','surgeon')
		  AND ($6::timestamptz IS NULL OR NOT EXISTS (
		      SELECT FROM theatre_session session
		      WHERE session.facility_id=r.facility_id AND session.slot && tstzrange($6,$7,'[)')
		        AND r.id IN (session.room_id,session.surgeon_id)
		  ))
	), eligible_staff AS (
		-- A new case has no case-specific grant yet. Intake creates the assignments
		-- before checking facility or practice grants for each selected staff member.
		SELECT p.id AS practice_id,p.reference,s.id AS staff_id,s.subject,
		       bool_or(g.capability='verify_clinical') AS can_verify_clinical,
		       bool_or(g.capability='verify_funding') AS can_verify_funding
		FROM practice p JOIN staff_grant g ON g.facility_id=p.facility_id
		  AND (g.scope_kind='facility' OR (g.scope_kind='practice' AND g.practice_id=p.id))
		JOIN staff s ON (s.facility_id,s.id)=(g.facility_id,g.staff_id)
		WHERE $5::boolean AND p.facility_id=$1 AND s.id<>$3
		  AND s.principal_kind='staff' AND s.inactive_at IS NULL
		  AND g.capability IN ('view_case','manage_task','verify_clinical','verify_funding') AND g.revoked_at IS NULL
		  AND g.valid_from<=statement_timestamp() AND (g.valid_until IS NULL OR g.valid_until>statement_timestamp())
		GROUP BY p.id,p.reference,s.id,s.subject
		HAVING bool_or(g.capability='view_case') AND bool_or(g.capability='manage_task')
	), practice_options AS (
		SELECT practice_id,reference,
		       jsonb_agg(jsonb_build_object('staffId',staff_id,'subject',subject) ORDER BY subject,staff_id)
		           FILTER (WHERE can_verify_clinical) AS owners,
		       jsonb_agg(jsonb_build_object('staffId',staff_id,'subject',subject) ORDER BY subject,staff_id)
		           FILTER (WHERE can_verify_funding) AS liaisons
		FROM eligible_staff
		GROUP BY practice_id,reference
		HAVING bool_or(can_verify_clinical) AND bool_or(can_verify_funding)
	)
	SELECT control.imports_enabled,epoch.id IS NOT NULL AND source.list_max_age IS NOT NULL,
	       jsonb_build_object(
	           'sourceId',source.id,'activeEpochId',epoch.id,'canRegisterSession',$4,'canRegisterCase',$5,
	           'canRecordWaiting',$8::boolean,'canRegisterBooking',$9::boolean,
	           'roomRefs',coalesce((SELECT jsonb_agg(source_ref ORDER BY source_ref) FROM configured WHERE resource_kind='room'),'[]'::jsonb),
	           'surgeonRefs',coalesce((SELECT jsonb_agg(source_ref ORDER BY source_ref) FROM configured WHERE resource_kind='surgeon'),'[]'::jsonb),
	           'practices',coalesce((SELECT jsonb_agg(jsonb_build_object('practiceId',practice_id,'practiceRef',reference,
	               'clinicalOwners',owners,'fundingLiaisons',liaisons) ORDER BY reference,practice_id) FROM practice_options),'[]'::jsonb))
	FROM source_system source JOIN site_control control ON control.facility_id=source.facility_id
	LEFT JOIN source_epoch epoch ON (epoch.facility_id,epoch.source_id)=(source.facility_id,source.id) AND epoch.active
	WHERE (source.facility_id,source.id)=($1,$2)
`

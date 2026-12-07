package cases

import (
	"database/sql"
	"errors"
	"net/http"

	"github.com/nyashahama/casebaton/internal/staff/core"
)

type clinicalListReview struct {
	BookingObservationID string  `json:"bookingObservationId"`
	PublicationID        *string `json:"publicationId"`
	ListedProcedure      string  `json:"listedProcedure"`
	ListedSide           string  `json:"listedSide"`
	CaseProcedure        string  `json:"caseProcedure"`
	CaseSide             string  `json:"caseSide"`
	CanConfirm           bool    `json:"canConfirm"`
}

func readClinicalListReview(r *http.Request, tx *sql.Tx, a core.Actor, task assignedTask) (*clinicalListReview, error) {
	review := &clinicalListReview{}
	err := tx.QueryRowContext(r.Context(), `
		SELECT o.id,o.import_id,o.listed_procedure,o.listed_side,c.procedure_code,c.side,
		       clinical_list_review_ready(o) AND staff_allowed($4,'verify_clinical','case',c.id)
		FROM booking b JOIN booking_observation o ON (o.facility_id,o.id)=(b.facility_id,b.current_observation_id)
		JOIN operative_case c ON (c.facility_id,c.id)=(b.facility_id,b.case_id)
		WHERE (b.facility_id,b.id,b.case_id)=($1,$2,$3)
	`, a.FacilityID, task.BookingID, task.CaseID, a.StaffID).
		Scan(&review.BookingObservationID, &review.PublicationID, &review.ListedProcedure, &review.ListedSide,
			&review.CaseProcedure, &review.CaseSide, &review.CanConfirm)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	review.CanConfirm = review.CanConfirm && (task.State == "open" || task.State == "in_progress" || task.State == "awaiting_evidence")
	return review, err
}

// Order these locks like import publication. The case lock in applyTaskAction follows.
func lockClinicalListSession(r *http.Request, tx *sql.Tx, a core.Actor, taskID string) (*string, error) {
	ctx := r.Context()
	var sessionID, namespace string
	err := tx.QueryRowContext(ctx, `
		SELECT s.id,src.namespace FROM work_task t
		JOIN booking b ON (b.facility_id,b.id)=(t.facility_id,t.booking_id)
		JOIN booking_observation o ON (o.facility_id,o.id)=(b.facility_id,b.current_observation_id)
		JOIN theatre_session s ON (s.facility_id,s.id)=(o.facility_id,o.session_id)
		JOIN source_system src ON (src.facility_id,src.id)=(s.facility_id,s.source_id)
		WHERE (t.facility_id,t.id,t.requirement_kind)=($1,$3,'clinical_list_review')
		  AND `+taskAssignedSQL+`
	`, a.FacilityID, a.StaffID, taskID).Scan(&sessionID, &namespace)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	if _, err := tx.ExecContext(ctx, "SELECT lock_import_session($1,$2)", a.FacilityID, sessionID); err != nil {
		return nil, err
	}
	if _, err := tx.ExecContext(ctx, "SELECT lock_readiness_source($1)", namespace); err != nil {
		return nil, err
	}
	return &sessionID, nil
}

func confirmClinicalListReview(r *http.Request, tx *sql.Tx, a core.Actor, task assignedTask, sessionID *string, observationID string) (string, error) {
	ctx := r.Context()
	if err := core.RequireCase(ctx, tx, a, verifyClinical, task.CaseID); err != nil {
		return "", err
	}
	if observationID == "" {
		return "", core.Problem(422, "booking_observation_required")
	}
	if sessionID == nil {
		return "", core.Problem(422, "verified_replacement_publication_required")
	}
	var current *string
	var evidence string
	err := tx.QueryRowContext(ctx, `
		SELECT current_observation_id FROM booking WHERE (facility_id,id,case_id)=($1,$2,$3) FOR SHARE NOWAIT
	`, a.FacilityID, task.BookingID, task.CaseID).Scan(&current)
	if core.IsSQLState(err, "55P03") {
		return "", core.Problem(409, "booking_update_in_progress")
	}
	if err != nil {
		return "", err
	}
	if current == nil || *current != observationID {
		return "", core.Problem(412, "booking_observation_changed")
	}
	// The evidence kind keeps this confirmation scoped to the roster discrepancy.
	err = tx.QueryRowContext(ctx, `
		INSERT INTO readiness_evidence
		   (facility_id,case_id,booking_id,kind,status,issuer,verified_by,source_observation_id,policy_id,
		    procedure_code,side,provider_id,item_ref)
		SELECT o.facility_id,o.case_id,o.booking_id,'clinical_list_review','verified',src.namespace,$4,
		       o.source_observation_id,sc.policy_id,o.listed_procedure,o.listed_side,o.surgeon_id,o.id::text
		FROM booking_observation o
		JOIN theatre_session s ON (s.facility_id,s.id)=(o.facility_id,o.session_id)
		JOIN source_system src ON (src.facility_id,src.id)=(s.facility_id,s.source_id)
		JOIN site_control sc ON sc.facility_id=o.facility_id
		WHERE (o.facility_id,o.id,o.session_id)=($1,$2,$3) AND clinical_list_review_ready(o)
		RETURNING id
	`, a.FacilityID, *current, sessionID, a.StaffID).Scan(&evidence)
	if errors.Is(err, sql.ErrNoRows) {
		return "", core.Problem(422, "verified_replacement_publication_required")
	}
	return evidence, err
}

package staff

import (
	"context"
	"database/sql"
	"errors"
	"net/http"
	"strings"
)

type intakeCaseInput struct {
	intakeProof
	PatientIssuer    string     `json:"patientIssuer"`
	PatientID        string     `json:"patientId"`
	CaseRef          string     `json:"caseRef"`
	ExistingPersonID string     `json:"existingPersonId,omitempty"`
	ExistingCaseID   string     `json:"existingCaseId,omitempty"`
	PracticeID       string     `json:"practiceId"`
	ClinicalOwnerID  string     `json:"clinicalOwnerId"`
	FundingLiaisonID string     `json:"fundingLiaisonId"`
	ProcedureCode    string     `json:"procedureCode"`
	Side             string     `json:"side"`
	PlanRef          string     `json:"planRef,omitempty"`
	Priority         string     `json:"priority"`
	WaitingSince     importTime `json:"waitingSince"`
	WaitingListRef   string     `json:"waitingListRef"`
}

func (in *intakeCaseInput) valid() bool {
	for _, id := range []*string{&in.PracticeID, &in.ClinicalOwnerID, &in.FundingLiaisonID, &in.ExistingPersonID, &in.ExistingCaseID} {
		*id = strings.ToLower(*id)
		if *id != "" && !fundingUUID.MatchString(*id) {
			return false
		}
	}
	return in.intakeProof.valid() && in.PracticeID != "" && in.ClinicalOwnerID != "" && in.FundingLiaisonID != "" &&
		(in.ExistingCaseID == "" || in.ExistingPersonID != "") &&
		importKey(in.PatientIssuer) && importKey(in.PatientID) && importKey(in.CaseRef) && importKey(in.ProcedureCode) &&
		(in.Side == "left" || in.Side == "right") && (in.PlanRef == "" || importKey(in.PlanRef)) &&
		importKey(in.Priority) && !in.WaitingSince.IsZero() && !in.WaitingSince.After(in.ObservedAt.Time) && importKey(in.WaitingListRef)
}

func registerIntakeCase(r *http.Request, tx *sql.Tx, a Actor) (Reply, error) {
	source, err := intakeSourceAccess(r, tx, a, registerIntakeCaseOperation)
	if err != nil {
		return Reply{}, err
	}
	if err := requireFacilityCommand(r, tx, a, "view_case"); err != nil {
		return Reply{}, err
	}
	var in intakeCaseInput
	if err := readCommandBody(r, &in); err != nil {
		return Reply{}, err
	}
	if !in.valid() {
		return Reply{}, problem(http.StatusUnprocessableEntity, "invalid_intake_case")
	}
	if in.ExistingCaseID != "" {
		if err := requireCase(r.Context(), tx, a, "view_case", in.ExistingCaseID); err != nil {
			return Reply{}, err
		}
	} else if in.ClinicalOwnerID == a.StaffID || in.FundingLiaisonID == a.StaffID {
		return Reply{}, problem(http.StatusUnprocessableEntity, "intake_self_assignment")
	}

	intent := struct {
		Source string
		Input  intakeCaseInput
	}{source, in}
	// An explicit local person can introduce an alias. Require the additional
	// source grant on both the original command and receipt replay.
	if in.ExistingPersonID != "" {
		if err := requireSource(r.Context(), tx, a, linkExistingIntakeIdentity, source); err != nil {
			return Reply{}, err
		}
	}
	return runAuthorizedCommand(r, tx, a, registerIntakeCaseOperation, "case", intent, http.StatusCreated, nil, func() (siteCommandResult, error) {
		return saveIntakeCase(r.Context(), tx, a, source, in)
	})
}

func saveIntakeCase(ctx context.Context, tx *sql.Tx, a Actor, source string, in intakeCaseInput) (siteCommandResult, error) {
	w, err := beginIntakeWrite(ctx, tx, a, source, registerIntakeCaseOperation, in.intakeProof)
	if err != nil {
		return siteCommandResult{}, err
	}
	if err := w.lockLinks(ctx, tx, in.PatientIssuer, in.PatientID, in.CaseRef, ""); err != nil {
		return siteCommandResult{}, err
	}
	exists, _, err := w.findLink(ctx, tx, "case", w.namespace, in.CaseRef)
	if err != nil {
		return siteCommandResult{}, err
	}
	if exists {
		return siteCommandResult{}, problem(http.StatusConflict, "identity_conflict")
	}
	if err := w.checkIdentityHistory(ctx, tx, "case", w.namespace, in.CaseRef, in.ExistingCaseID); err != nil {
		return siteCommandResult{}, err
	}
	person, err := w.intakePerson(ctx, tx, in)
	if err != nil {
		return siteCommandResult{}, err
	}
	caseID, version, err := w.intakeCase(ctx, tx, in, person)
	if err != nil {
		return siteCommandResult{}, err
	}
	if err := w.linkNew(ctx, tx, "case", w.namespace, in.CaseRef, caseID); err != nil {
		return siteCommandResult{}, err
	}
	result := w.result(caseID)
	result.body["caseId"], result.body["personId"], result.body["caseVersion"] = caseID, person, version
	result.body["linkedExistingIdentity"] = in.ExistingPersonID != ""
	return result, nil
}

// Keep older identities as evidence against accidental registration of a duplicate.
// An explicit local target can be verified only if the old records agree.
func (w intakeWrite) checkIdentityHistory(ctx context.Context, tx *sql.Tx, kind, issuer, key, expected string) error {
	var conflict bool
	err := tx.QueryRowContext(ctx, `
		SELECT EXISTS (
		    SELECT FROM source_entity e
		    LEFT JOIN identity_link_revision r ON (r.facility_id,r.entity_id)=(e.facility_id,e.id) AND r.state='verified'
		    WHERE (e.facility_id,e.entity_kind,e.issuer,e.external_key)=($1,$2,$3,$4)
		      AND (r.revision IS NULL OR coalesce(r.person_id,r.case_id,r.booking_id) IS DISTINCT FROM nullif($5,'')::uuid
		           OR $5='')
		)
	`, w.actor.FacilityID, kind, issuer, key, expected).Scan(&conflict)
	if err != nil {
		return err
	}
	if conflict {
		return problem(http.StatusConflict, "identity_conflict")
	}
	return nil
}

func (w intakeWrite) intakePerson(ctx context.Context, tx *sql.Tx, in intakeCaseInput) (string, error) {
	exists, target, err := w.findLink(ctx, tx, "patient", in.PatientIssuer, in.PatientID)
	if err != nil {
		return "", err
	}
	if err := w.checkIdentityHistory(ctx, tx, "patient", in.PatientIssuer, in.PatientID, in.ExistingPersonID); err != nil {
		return "", err
	}
	if exists {
		if target == nil || *target != in.ExistingPersonID {
			return "", problem(http.StatusConflict, "identity_conflict")
		}
		return *target, nil
	}
	person := in.ExistingPersonID
	if person == "" {
		err = tx.QueryRowContext(ctx, "INSERT INTO person (facility_id) VALUES ($1) RETURNING id", w.actor.FacilityID).Scan(&person)
	} else {
		var found string
		err = tx.QueryRowContext(ctx, "SELECT id FROM person WHERE (facility_id,id)=($1,$2)", w.actor.FacilityID, person).Scan(&found)
		if errors.Is(err, sql.ErrNoRows) {
			return "", problem(http.StatusNotFound, "not_found")
		}
	}
	if err != nil {
		return "", err
	}
	return person, w.linkNew(ctx, tx, "patient", in.PatientIssuer, in.PatientID, person)
}

func (w intakeWrite) intakeCase(ctx context.Context, tx *sql.Tx, in intakeCaseInput, person string) (string, int64, error) {
	facility := w.actor.FacilityID
	if in.ExistingCaseID != "" {
		var version int64
		err := tx.QueryRowContext(ctx, `
			SELECT c.version FROM operative_case c
			WHERE (c.facility_id,c.id,c.person_id,c.practice_id,c.clinical_owner_id)=($1,$2,$3,$4,$5)
			  AND (c.procedure_code,c.side,c.priority,c.waiting_since,c.waiting_list_ref)=($6,$7,$8,$9,$10)
			  AND c.plan_ref IS NOT DISTINCT FROM nullif($11,'')
			  AND EXISTS (SELECT FROM case_assignment a WHERE (a.facility_id,a.case_id,a.staff_id,a.duty)=($1,c.id,$12,'funding')
			              AND a.ended_at IS NULL AND a.assigned_at<=clock_timestamp())
			  AND NOT EXISTS (
			      SELECT FROM source_entity e JOIN LATERAL (
			          SELECT case_id FROM identity_link_revision WHERE (facility_id,entity_id)=(e.facility_id,e.id)
			          ORDER BY revision DESC LIMIT 1
			      ) current ON current.case_id=c.id
			      WHERE (e.facility_id,e.epoch_id,e.entity_kind,e.issuer)=($1,$13,'case',$14)
			  )
			FOR UPDATE OF c
		`, facility, in.ExistingCaseID, person, in.PracticeID, in.ClinicalOwnerID, in.ProcedureCode, in.Side, in.Priority,
			in.WaitingSince.Time, in.WaitingListRef, in.PlanRef, in.FundingLiaisonID, w.epoch, w.namespace).Scan(&version)
		if errors.Is(err, sql.ErrNoRows) {
			return "", 0, problem(http.StatusConflict, "case_identity_conflict")
		}
		return in.ExistingCaseID, version, err
	}
	var id string
	var version int64
	err := tx.QueryRowContext(ctx, `
		INSERT INTO operative_case (facility_id,person_id,practice_id,clinical_owner_id,procedure_code,side,plan_ref,
		    priority,priority_assigned_at,waiting_since,waiting_list_ref)
		SELECT $1,$2,p.id,c.id,$6::text,$7::text,nullif($8,''),$9,$12,$10,$11::text
		FROM practice p JOIN staff c USING(facility_id) JOIN staff f USING(facility_id)
		WHERE (p.facility_id,p.id,c.id,f.id)=($1,$3,$4,$5)
		  AND c.inactive_at IS NULL AND f.inactive_at IS NULL
		  AND c.principal_kind='staff' AND f.principal_kind='staff'
		  AND NOT EXISTS (SELECT FROM operative_case prior WHERE prior.facility_id=$1
		      AND (prior.waiting_list_ref=$11 OR (prior.person_id,prior.procedure_code,prior.side)=($2,$6,$7)))
		RETURNING id,version
	`, facility, person, in.PracticeID, in.ClinicalOwnerID, in.FundingLiaisonID, in.ProcedureCode, in.Side, in.PlanRef,
		in.Priority, in.WaitingSince.Time, in.WaitingListRef, in.ObservedAt.Time).Scan(&id, &version)
	if errors.Is(err, sql.ErrNoRows) {
		return "", 0, problem(http.StatusConflict, "case_identity_or_assignment_conflict")
	}
	if err != nil {
		return "", 0, err
	}
	_, err = tx.ExecContext(ctx, `
		INSERT INTO case_assignment (facility_id,case_id,staff_id,duty,assigned_by)
		VALUES ($1,$2,$3,'clinical',$5),($1,$2,$4,'funding',$5)
	`, facility, id, in.ClinicalOwnerID, in.FundingLiaisonID, w.actor.StaffID)
	if err != nil {
		return "", 0, err
	}
	// A named owner needs the site's applicable grants. Intake creates only the
	// assignment, which never grants a new capability to a staff member.
	var eligible bool
	err = tx.QueryRowContext(ctx, `
		SELECT staff_allowed($1,'view_case','case',$3)
		   AND staff_allowed($1,'manage_task','case',$3) AND staff_allowed($1,'verify_clinical','case',$3)
		   AND staff_allowed($2,'view_case','case',$3)
		   AND staff_allowed($2,'manage_task','case',$3) AND staff_allowed($2,'verify_funding','case',$3)
	`,
		in.ClinicalOwnerID, in.FundingLiaisonID, id).Scan(&eligible)
	if err == nil && !eligible {
		return "", 0, problem(http.StatusUnprocessableEntity, "intake_assignment_without_authority")
	}
	return id, version, err
}

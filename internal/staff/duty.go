package staff

import (
	"database/sql"
	"errors"
	"net/http"
	"strings"
	"time"
)

// The duty roster names who holds each escalation duty, and the handover note carries
// context from one shift to the next. Theatre leads and supervisors change both.

const (
	manageDuty            = "manage_duty"
	assignDutyOperation   = "assign_duty"
	saveHandoverOperation = "save_handover"
)

var dutyCodes = []string{"duty_coordinator", "clinical_lead", "theatre_lead", "booker_on_call"}

type dutyHolder struct {
	DutyCode   string    `json:"dutyCode"`
	StaffID    string    `json:"staffId"`
	Name       string    `json:"name"`
	Until      time.Time `json:"until"`
	AssignedBy string    `json:"assignedBy"`
	AssignedAt time.Time `json:"assignedAt"`
}

type handover struct {
	Revision  int64     `json:"revision"`
	Body      string    `json:"body"`
	WrittenBy string    `json:"writtenBy"`
	WrittenAt time.Time `json:"writtenAt"`
}

type staffName struct {
	StaffID string `json:"staffId"`
	Name    string `json:"name"`
}

// Anyone who coordinates theatre work may read the roster and handover. Only manage_duty changes them.
func requireDutyReader(r *http.Request, tx *sql.Tx, a Actor) (canManage bool, err error) {
	for _, capability := range []string{manageDuty, "view_worklist", "manage_task"} {
		ok, err := allowed(r.Context(), tx, a, capability, "any", nil)
		if err != nil || ok {
			return ok && capability == manageDuty, err
		}
	}
	return false, problem(http.StatusForbidden, "not_permitted")
}

// displayName is the SQL for a staff row's name, falling back to the sign-in subject.
func displayName(alias string) string {
	return `coalesce((SELECT display_name FROM staff_profile p WHERE (p.facility_id,p.staff_id)=(` +
		alias + `.facility_id,` + alias + `.id)),` + alias + `.subject)`
}

func dutyRoster(r *http.Request, tx *sql.Tx, a Actor) (Reply, error) {
	canManage, err := requireDutyReader(r, tx, a)
	if err != nil {
		return Reply{}, err
	}
	ctx := r.Context()
	rows, err := tx.QueryContext(ctx, `
		SELECT DISTINCT ON (d.duty_code) d.duty_code,d.staff_id,`+displayName("s")+`,d.until,
		       (SELECT `+displayName("b")+` FROM staff b WHERE (b.facility_id,b.id)=(d.facility_id,d.assigned_by)),
		       d.assigned_at
		FROM duty_assignment d JOIN staff s ON (s.facility_id,s.id)=(d.facility_id,d.staff_id)
		WHERE d.facility_id=$1
		ORDER BY d.duty_code,d.assigned_at DESC,d.id DESC
	`, a.FacilityID)
	if err != nil {
		return Reply{}, err
	}
	defer rows.Close()
	roster := []dutyHolder{}
	for rows.Next() {
		var d dutyHolder
		if err := rows.Scan(&d.DutyCode, &d.StaffID, &d.Name, &d.Until, &d.AssignedBy, &d.AssignedAt); err != nil {
			return Reply{}, err
		}
		// An expired assignment leaves the duty uncovered.
		if d.Until.After(time.Now()) {
			roster = append(roster, d)
		}
	}
	if err := rows.Err(); err != nil {
		return Reply{}, err
	}

	var note *handover
	var h handover
	err = tx.QueryRowContext(ctx, `
		SELECT n.revision,n.body,`+displayName("w")+`,n.written_at
		FROM handover_note n JOIN staff w ON (w.facility_id,w.id)=(n.facility_id,n.written_by)
		WHERE n.facility_id=$1 ORDER BY n.revision DESC LIMIT 1
	`, a.FacilityID).Scan(&h.Revision, &h.Body, &h.WrittenBy, &h.WrittenAt)
	switch {
	case err == nil:
		note = &h
	case !errors.Is(err, sql.ErrNoRows):
		return Reply{}, err
	}

	// Duty can go to any active member who coordinates theatre work.
	people := []staffName{}
	rows, err = tx.QueryContext(ctx, `
		SELECT s.id,`+displayName("s")+` FROM staff s
		WHERE s.facility_id=$1 AND s.principal_kind='staff' AND s.inactive_at IS NULL
		  AND EXISTS (SELECT FROM staff_grant g WHERE (g.facility_id,g.staff_id)=(s.facility_id,s.id) AND g.revoked_at IS NULL
		              AND g.capability IN ('manage_task','view_worklist','manage_duty','submit_booking_move','verify_clinical')
		              AND (g.valid_until IS NULL OR g.valid_until>statement_timestamp()))
		ORDER BY 2,1
	`, a.FacilityID)
	if err != nil {
		return Reply{}, err
	}
	defer rows.Close()
	for rows.Next() {
		var p staffName
		if err := rows.Scan(&p.StaffID, &p.Name); err != nil {
			return Reply{}, err
		}
		people = append(people, p)
	}
	if err := rows.Err(); err != nil {
		return Reply{}, err
	}
	return Reply{Body: map[string]any{"roster": roster, "handover": note, "staff": people,
		"dutyCodes": dutyCodes, "canManage": canManage}}, nil
}

type dutyInput struct {
	DutyCode string    `json:"dutyCode"`
	StaffID  string    `json:"staffId"`
	Until    time.Time `json:"until"`
}

func assignDuty(r *http.Request, tx *sql.Tx, a Actor) (Reply, error) {
	var input dutyInput
	if err := readCommandBody(r, &input); err != nil {
		return Reply{}, err
	}
	input.StaffID = strings.ToLower(input.StaffID)
	valid := false
	for _, code := range dutyCodes {
		valid = valid || code == input.DutyCode
	}
	now := time.Now()
	if !valid || !uuidPattern.MatchString(input.StaffID) || !input.Until.After(now) || input.Until.After(now.Add(14*24*time.Hour)) {
		return Reply{}, problem(http.StatusUnprocessableEntity, "invalid_duty")
	}
	return runSiteCommandWithGrant(r, tx, a, assignDutyOperation, manageDuty, "duty_assignment", input, func() (siteCommandResult, error) {
		var id string
		err := tx.QueryRowContext(r.Context(), `
			INSERT INTO duty_assignment (facility_id,duty_code,staff_id,until,assigned_by)
			SELECT $1,$2,s.id,$4,$5 FROM staff s
			WHERE (s.facility_id,s.id)=($1,$3) AND s.principal_kind='staff' AND s.inactive_at IS NULL
			RETURNING id
		`, a.FacilityID, input.DutyCode, input.StaffID, input.Until, a.StaffID).Scan(&id)
		if errors.Is(err, sql.ErrNoRows) {
			return siteCommandResult{}, problem(http.StatusUnprocessableEntity, "invalid_duty")
		}
		if err != nil {
			return siteCommandResult{}, err
		}
		return siteCommandResult{target: id, body: map[string]any{"assignmentId": id, "dutyCode": input.DutyCode, "staffId": input.StaffID}}, nil
	})
}

type handoverInput struct {
	Body string `json:"body"`
	// The revision the writer started from. A newer revision means someone else saved first.
	BaseRevision int64 `json:"baseRevision"`
}

func saveHandover(r *http.Request, tx *sql.Tx, a Actor) (Reply, error) {
	var input handoverInput
	if err := readCommandBody(r, &input); err != nil {
		return Reply{}, err
	}
	if len(input.Body) > 4000 || input.BaseRevision < 0 {
		return Reply{}, problem(http.StatusUnprocessableEntity, "invalid_handover")
	}
	return runSiteCommandWithGrant(r, tx, a, saveHandoverOperation, manageDuty, "handover_note", input, func() (siteCommandResult, error) {
		ctx := r.Context()
		// Serialize writers so two saves from the same base cannot both succeed.
		if _, err := tx.ExecContext(ctx, "SELECT pg_advisory_xact_lock(hashtextextended('handover:' || $1::text, 0))", a.FacilityID); err != nil {
			return siteCommandResult{}, err
		}
		var latest int64
		if err := tx.QueryRowContext(ctx, "SELECT coalesce(max(revision),0) FROM handover_note WHERE facility_id=$1", a.FacilityID).Scan(&latest); err != nil {
			return siteCommandResult{}, err
		}
		if latest != input.BaseRevision {
			return siteCommandResult{}, problem(http.StatusPreconditionFailed, "version_changed")
		}
		if _, err := tx.ExecContext(ctx, "INSERT INTO handover_note (facility_id,revision,body,written_by) VALUES ($1,$2,$3,$4)",
			a.FacilityID, latest+1, input.Body, a.StaffID); err != nil {
			return siteCommandResult{}, err
		}
		return siteCommandResult{target: a.FacilityID, auditRef: "handover", body: map[string]any{"revision": latest + 1}}, nil
	})
}

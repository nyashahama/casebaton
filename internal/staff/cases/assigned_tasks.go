package cases

import (
	"database/sql"
	"errors"
	"net/http"
	"strings"
	"time"

	"github.com/nyashahama/casebaton/internal/staff/core"
)

const TaskOperation = "record_task_action"
const manageTask = "manage_task"
const clinicalListReviewKind = "clinical_list_review"
const verifyClinical = "verify_clinical"

type assignedTask struct {
	TaskID            string              `json:"taskId"`
	CaseID            string              `json:"caseId"`
	Kind              string              `json:"kind"`
	Context           string              `json:"context"`
	BookingID         *string             `json:"bookingId"`
	OpeningID         *string             `json:"openingId"`
	Version           int64               `json:"version"`
	State             string              `json:"state"`
	OwnerStaffID      *string             `json:"ownerStaffId"`
	OwnerRole         *string             `json:"ownerRole"`
	EscalationOwnerID *string             `json:"escalationOwnerId"`
	DueAt             time.Time           `json:"dueAt"`
	EvidenceID        *string             `json:"evidenceId"`
	ClinicalReview    *clinicalListReview `json:"clinicalReview,omitempty"`
	// The detail view names people instead of showing staff IDs.
	OwnerName           string     `json:"ownerName,omitempty"`
	EscalationOwnerName string     `json:"escalationOwnerName,omitempty"`
	Assignees           []assignee `json:"assignees,omitempty"`
}

// An assignee is someone a task can be handed to: they can see the case and manage its tasks.
type assignee struct {
	StaffID string `json:"staffId"`
	Name    string `json:"name"`
}

const taskFields = `t.id,t.case_id,t.requirement_kind,t.context_kind,t.booking_id,t.opening_id,t.version,effective_task_state(t),
	t.owner_staff_id,(SELECT coalesce((SELECT display_name FROM staff_profile p WHERE (p.facility_id,p.staff_id)=(s.facility_id,s.id)),s.subject) FROM staff s WHERE (s.facility_id,s.id)=(t.facility_id,t.owner_staff_id)),
	t.owner_role,t.escalation_owner_id,(SELECT coalesce((SELECT display_name FROM staff_profile p WHERE (p.facility_id,p.staff_id)=(s.facility_id,s.id)),s.subject) FROM staff s WHERE (s.facility_id,s.id)=(t.facility_id,t.escalation_owner_id)),
	t.due_at,t.evidence_id`

func (t *assignedTask) scan(row interface{ Scan(...any) error }) error {
	return row.Scan(&t.TaskID, &t.CaseID, &t.Kind, &t.Context, &t.BookingID, &t.OpeningID, &t.Version, &t.State,
		&t.OwnerStaffID, &t.OwnerName, &t.OwnerRole, &t.EscalationOwnerID, &t.EscalationOwnerName, &t.DueAt, &t.EvidenceID)
}

// A role-owned task can only be claimed by a current holder of that role for the case.
const taskAssignedSQL = `(t.owner_staff_id=$2 OR has_task_role($2,t.owner_role,t.case_id))`

func ListAssignedTasks(r *http.Request, tx *sql.Tx, a core.Actor) (core.Reply, error) {
	limit, dueAt, id, err := core.ReadPage(r)
	if err != nil {
		return core.Reply{}, err
	}
	state := r.URL.Query().Get("state")
	if state != "" && state != "open" && state != "closed" && state != "all" {
		return core.Reply{}, core.Problem(400, "invalid_task_state")
	}
	rows, err := tx.QueryContext(r.Context(), `
		SELECT `+taskFields+` FROM work_task t WHERE t.facility_id=$1
		  AND ($6='all' OR ((effective_task_state(t) IN ('resolved','withdrawn')) = ($6='closed')))
		  AND ($3::timestamptz IS NULL OR (t.due_at,t.id)>($3,$4::uuid))
		  AND `+taskAssignedSQL+`
		  AND staff_allowed($2,'view_case','case',t.case_id) AND staff_allowed($2,'manage_task','case',t.case_id)
		ORDER BY t.due_at,t.id LIMIT $5
	`, a.FacilityID, a.StaffID, dueAt, id, limit+1, state)
	if err != nil {
		return core.Reply{}, err
	}
	defer rows.Close()
	items := []assignedTask{}
	for rows.Next() {
		var item assignedTask
		if err := item.scan(rows); err != nil {
			return core.Reply{}, err
		}
		items = append(items, item)
	}
	if err := rows.Err(); err != nil {
		return core.Reply{}, err
	}
	var next *string
	if len(items) > limit {
		items = items[:limit]
		next = core.NextTaskCursor(items[limit-1].DueAt, items[limit-1].TaskID)
	}
	if err := core.AuditAccess(r, tx, a, "work_task", "allowed"); err != nil {
		return core.Reply{}, err
	}
	return core.Reply{Body: map[string]any{"items": items, "nextCursor": next}}, nil
}

func taskCase(r *http.Request, tx *sql.Tx, a core.Actor, taskID string) (string, error) {
	if !core.UUIDPattern.MatchString(taskID) {
		return "", core.Problem(404, "not_found")
	}
	var caseID string
	err := tx.QueryRowContext(r.Context(), "SELECT case_id FROM work_task WHERE (facility_id,id)=($1,$2)", a.FacilityID, taskID).Scan(&caseID)
	if errors.Is(err, sql.ErrNoRows) {
		return "", core.Problem(404, "not_found")
	}
	return caseID, err
}

func TaskDetail(r *http.Request, tx *sql.Tx, a core.Actor) (core.Reply, error) {
	taskID := strings.ToLower(r.PathValue("task"))
	var item assignedTask
	err := readAssignedTask(r, tx, a, taskID, false, &item)
	if err != nil {
		return core.Reply{}, err
	}
	if item.Kind == clinicalListReviewKind && item.BookingID != nil {
		review, err := readClinicalListReview(r, tx, a, item)
		if err != nil {
			return core.Reply{}, err
		}
		item.ClinicalReview = review
	}
	if err := readTaskPeople(r, tx, a, &item); err != nil {
		return core.Reply{}, err
	}
	if err := core.AuditAccess(r, tx, a, "work_task", "allowed"); err != nil {
		return core.Reply{}, err
	}
	return core.Reply{Body: item}, nil
}

// readTaskPeople names the owner and escalation owner and lists who could take the task over.
func readTaskPeople(r *http.Request, tx *sql.Tx, a core.Actor, item *assignedTask) error {
	ctx := r.Context()
	err := tx.QueryRowContext(ctx, `
		SELECT coalesce((SELECT `+core.DisplayNameSQL("s")+` FROM staff s WHERE (s.facility_id,s.id)=($1,$2::uuid)),
		                initcap(replace($3,'_',' ')),''),
		       coalesce((SELECT `+core.DisplayNameSQL("s")+` FROM staff s WHERE (s.facility_id,s.id)=($1,$4::uuid)),'')
	`, a.FacilityID, item.OwnerStaffID, item.OwnerRole, item.EscalationOwnerID).Scan(&item.OwnerName, &item.EscalationOwnerName)
	if err != nil {
		return err
	}
	// Evidence work goes only to people who could record that evidence themselves.
	verify := ""
	switch item.Kind {
	case "funding", "clinical", "anaesthesia", "resources":
		verify = "verify_" + item.Kind
	}
	rows, err := tx.QueryContext(ctx, `
		SELECT s.id,`+core.DisplayNameSQL("s")+` FROM staff s
		WHERE s.facility_id=$1 AND s.id<>$2
		  AND staff_allowed(s.id,'view_case','case',$3) AND staff_allowed(s.id,'`+manageTask+`','case',$3)
		  AND ($4='' OR staff_allowed(s.id,$4,'case',$3))
		ORDER BY 2,1 LIMIT 50
	`, a.FacilityID, a.StaffID, item.CaseID, verify)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var person assignee
		if err := rows.Scan(&person.StaffID, &person.Name); err != nil {
			return err
		}
		item.Assignees = append(item.Assignees, person)
	}
	return rows.Err()
}

func readAssignedTask(r *http.Request, tx *sql.Tx, a core.Actor, taskID string, lock bool, item *assignedTask) error {
	if !core.UUIDPattern.MatchString(taskID) {
		return core.Problem(404, "not_found")
	}
	query := `SELECT ` + taskFields + ` FROM work_task t WHERE (t.facility_id,t.id)=($1,$3) AND ` + taskAssignedSQL + `
		AND staff_allowed($2,'view_case','case',t.case_id) AND staff_allowed($2,'manage_task','case',t.case_id)`
	if lock {
		query += " FOR UPDATE OF t"
	}
	err := item.scan(tx.QueryRowContext(r.Context(), query, a.FacilityID, a.StaffID, taskID))
	if errors.Is(err, sql.ErrNoRows) {
		return core.Problem(404, "not_found")
	}
	return err
}

type taskAction struct {
	Action               string `json:"action"`
	OwnerStaffID         string `json:"ownerStaffId,omitempty"`
	Reason               string `json:"reason"`
	BookingObservationID string `json:"bookingObservationId,omitempty"`
}

func RecordTaskAction(r *http.Request, tx *sql.Tx, a core.Actor) (core.Reply, error) {
	id := strings.ToLower(r.PathValue("task"))
	caseID, err := taskCase(r, tx, a, id)
	if err != nil {
		return core.Reply{}, err
	}
	if err := core.RequireCase(r.Context(), tx, a, manageTask, caseID); err != nil {
		return core.Reply{}, err
	}
	version, err := core.ExpectedVersion(r)
	if err != nil {
		return core.Reply{}, err
	}
	var input taskAction
	if err := core.ReadCommandBody(r, &input); err != nil {
		return core.Reply{}, err
	}
	if !core.ValidKey(input.Reason) || (input.Action == "handover") != (input.OwnerStaffID != "") ||
		(input.Action == "handover" && !core.UUIDPattern.MatchString(input.OwnerStaffID)) ||
		(input.BookingObservationID != "" && (input.Action != "resolve" || !core.UUIDPattern.MatchString(input.BookingObservationID))) {
		return core.Reply{}, core.Problem(422, "invalid_task_action")
	}
	input.BookingObservationID = strings.ToLower(input.BookingObservationID)
	intent := struct {
		ID      string
		Version int64
		Input   taskAction
	}{id, version, input}
	authorizeReplay := func() error { return authorizeTaskReceipt(r, tx, a, caseID) }
	return core.RunAuthorizedCommand(r, tx, a, TaskOperation, "work_task", intent, http.StatusOK, authorizeReplay, func() (core.CommandResult, error) {
		return applyTaskAction(r, tx, a, id, caseID, version, input)
	})
}

func applyTaskAction(r *http.Request, tx *sql.Tx, a core.Actor, id, caseID string, version int64, input taskAction) (core.CommandResult, error) {
	ctx := r.Context()
	var sessionID *string
	if input.Action == "resolve" && input.BookingObservationID != "" {
		// Use the publisher's lock order before taking the case and task locks.
		var err error
		sessionID, err = lockClinicalListSession(r, tx, a, id)
		if err != nil {
			return core.CommandResult{}, err
		}
	}
	// An owner change also advances the case. Take that lock before touching the task.
	if _, err := tx.ExecContext(ctx, "SELECT id FROM operative_case WHERE (facility_id,id)=($1,$2) FOR UPDATE", a.FacilityID, caseID); err != nil {
		return core.CommandResult{}, err
	}
	var item assignedTask
	if err := readAssignedTask(r, tx, a, id, true, &item); err != nil {
		return core.CommandResult{}, err
	}
	if item.Version != version {
		return core.CommandResult{}, core.Problem(412, "version_changed")
	}
	if item.State != "open" && item.State != "in_progress" && item.State != "awaiting_evidence" {
		return core.CommandResult{}, core.Problem(409, "task_closed")
	}
	owner, state, evidenceID := a.StaffID, "open", item.EvidenceID
	switch input.Action {
	case "acknowledge":
		if item.State != "open" {
			return core.CommandResult{}, core.Problem(409, "task_already_acknowledged")
		}
		state = "in_progress"
	case "resolve":
		releaseFollowUp := item.Context == "booking" && (item.Kind == "displacement_follow_up" || item.Kind == "patient_follow_up")
		moveFollowUp := item.Context == "opening" && (item.Kind == "move_follow_up" || item.Kind == "move_withdrawal_follow_up")
		switch {
		case item.Kind == clinicalListReviewKind && item.BookingID != nil:
			proof, err := confirmClinicalListReview(r, tx, a, item, sessionID, input.BookingObservationID)
			if err != nil {
				return core.CommandResult{}, err
			}
			evidenceID = &proof
		case !releaseFollowUp && !moveFollowUp:
			return core.CommandResult{}, core.Problem(422, "task_requires_workflow_evidence")
		case input.BookingObservationID != "":
			return core.CommandResult{}, core.Problem(422, "invalid_task_action")
		}
		state = "resolved"
	case "handover":
		owner = strings.ToLower(input.OwnerStaffID)
	case "escalate":
		if item.EscalationOwnerID == nil {
			return core.CommandResult{}, core.Problem(422, "escalation_owner_required")
		}
		owner = *item.EscalationOwnerID
	default:
		return core.CommandResult{}, core.Problem(422, "invalid_task_action")
	}
	if input.Action == "handover" || input.Action == "escalate" {
		assignee := core.Actor{FacilityID: a.FacilityID, StaffID: owner}
		if owner == a.StaffID {
			return core.CommandResult{}, core.Problem(422, "invalid_task_owner")
		}
		for _, cap := range []string{"view_case", manageTask} {
			ok, err := core.Allowed(r.Context(), tx, assignee, cap, "case", caseID)
			if err != nil {
				return core.CommandResult{}, err
			}
			if !ok {
				return core.CommandResult{}, core.Problem(422, "invalid_task_owner")
			}
		}
	}
	err := item.scan(tx.QueryRowContext(r.Context(), `
		UPDATE work_task t SET state=$3,owner_staff_id=$4,owner_role=NULL,changed_by=$5,reason=$6,evidence_id=$7
		WHERE (t.facility_id,t.id)=($1,$2) RETURNING `+taskFields,
		a.FacilityID, id, state, owner, a.StaffID, input.Reason, evidenceID))
	if err != nil {
		return core.CommandResult{}, err
	}
	result := map[string]any{
		"taskId": item.TaskID, "caseId": item.CaseID, "version": item.Version, "state": item.State,
		"ownerStaffId": item.OwnerStaffID, "evidenceId": item.EvidenceID, "action": input.Action,
	}
	if input.BookingObservationID != "" {
		result["bookingObservationId"] = input.BookingObservationID
	}
	return core.CommandResult{Target: id, Body: result}, nil
}

func TaskReceipt(r *http.Request, tx *sql.Tx, a core.Actor) (core.Reply, error) {
	return core.ReadAuthorizedReceipt(r, tx, a, TaskOperation, func(taskID string) error {
		caseID, err := taskCase(r, tx, a, taskID)
		if err != nil {
			return err
		}
		return authorizeTaskReceipt(r, tx, a, caseID)
	})
}

// Recorded clinical confirmations retain their clinical access requirement on replay.
func authorizeTaskReceipt(r *http.Request, tx *sql.Tx, a core.Actor, caseID string) error {
	ctx := r.Context()
	if err := core.HoldCaseAccess(ctx, tx, a, manageTask, caseID); err != nil {
		return err
	}
	key, err := core.IdempotencyKey(r)
	if err != nil {
		return err
	}
	var clinical bool
	if err := tx.QueryRowContext(ctx, `
		SELECT result ? 'bookingObservationId' FROM command_receipt
		WHERE (facility_id,principal_id,operation,idempotency_key)=($1,$2,$3,$4)
	`, a.FacilityID, a.StaffID, TaskOperation, key).Scan(&clinical); err != nil {
		return err
	}
	if clinical {
		if err := core.RequireCase(ctx, tx, a, "view_case", caseID); err != nil {
			return err
		}
		return core.RequireCase(ctx, tx, a, verifyClinical, caseID)
	}
	return nil
}

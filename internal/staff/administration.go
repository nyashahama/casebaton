package staff

import (
	"database/sql"
	"encoding/json"
	"errors"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5/pgconn"
)

// Site administration manages who can sign in and which role bundles they hold.
// Every change runs through a checked SQL function (db/migrations/021) that refuses
// a caller without manage_membership and refuses changes to the caller's own access.

const (
	manageMembership        = "manage_membership"
	viewAudit               = "view_audit"
	memberActionOperation   = "manage_member"
	inviteMemberOperation   = "invite_member"
	withdrawInviteOperation = "withdraw_invitation"
)

// Roles an administrator can assign. Each maps to role_capabilities() in SQL.
var assignableRoles = []string{"theatre_clerk", "theatre_lead", "hospital_booker", "funding_liaison", "surgeon",
	"anaesthetist", "pharmacy", "finance_reviewer", "register_reviewer", "report_reviewer", "site_administrator"}

type memberRole struct {
	Role       string  `json:"role"`
	PracticeID *string `json:"practiceId"`
}

type member struct {
	StaffID      string       `json:"staffId"`
	Subject      string       `json:"subject"`
	Name         *string      `json:"name"`
	Email        *string      `json:"email"`
	Status       string       `json:"status"`
	Roles        []memberRole `json:"roles"`
	Capabilities []string     `json:"capabilities"`
	LastActive   *time.Time   `json:"lastActive"`
}

type invitation struct {
	ID         string    `json:"id"`
	Email      string    `json:"email"`
	Name       string    `json:"name"`
	Role       string    `json:"role"`
	PracticeID *string   `json:"practiceId"`
	InvitedAt  time.Time `json:"invitedAt"`
	ExpiresAt  time.Time `json:"expiresAt"`
}

func requireAdministrator(r *http.Request, tx *sql.Tx, a Actor) error {
	return requireFacilityCommand(r, tx, a, manageMembership)
}

// listMembers returns every staff identity at the site with its live roles. It holds no patient data.
func listMembers(r *http.Request, tx *sql.Tx, a Actor) (Reply, error) {
	if err := requireAdministrator(r, tx, a); err != nil {
		return Reply{}, err
	}
	ctx := r.Context()
	rows, err := tx.QueryContext(ctx, `
		SELECT s.id,s.subject,p.display_name,p.email,s.inactive_at IS NULL,
		       coalesce((SELECT jsonb_agg(DISTINCT jsonb_build_object('role',g.role_code,'practiceId',g.practice_id))
		                 FROM staff_grant g WHERE (g.facility_id,g.staff_id)=(s.facility_id,s.id) AND g.revoked_at IS NULL
		                   AND (g.valid_until IS NULL OR g.valid_until>statement_timestamp())),'[]'),
		       coalesce((SELECT jsonb_agg(DISTINCT g.capability ORDER BY g.capability)
		                 FROM staff_grant g WHERE (g.facility_id,g.staff_id)=(s.facility_id,s.id) AND g.revoked_at IS NULL
		                   AND (g.valid_until IS NULL OR g.valid_until>statement_timestamp())),'[]'),
		       (SELECT max(k.issued_at) FROM staff_session k WHERE (k.facility_id,k.staff_id)=(s.facility_id,s.id))
		FROM staff s LEFT JOIN staff_profile p ON (p.facility_id,p.staff_id)=(s.facility_id,s.id)
		WHERE s.facility_id=$1 AND s.principal_kind='staff'
		ORDER BY s.inactive_at IS NOT NULL, lower(coalesce(p.display_name,s.subject)), s.id
	`, a.FacilityID)
	if err != nil {
		return Reply{}, err
	}
	defer rows.Close()
	members := []member{}
	for rows.Next() {
		var m member
		var active bool
		var roles, capabilities []byte
		if err := rows.Scan(&m.StaffID, &m.Subject, &m.Name, &m.Email, &active, &roles, &capabilities, &m.LastActive); err != nil {
			return Reply{}, err
		}
		m.Status = "suspended"
		if active {
			m.Status = "active"
		}
		if err := json.Unmarshal(roles, &m.Roles); err != nil {
			return Reply{}, err
		}
		if err := json.Unmarshal(capabilities, &m.Capabilities); err != nil {
			return Reply{}, err
		}
		members = append(members, m)
	}
	if err := rows.Err(); err != nil {
		return Reply{}, err
	}

	invitations := []invitation{}
	rows, err = tx.QueryContext(ctx, `
		SELECT id,email,display_name,role_code,practice_id,invited_at,expires_at FROM staff_invitation
		WHERE facility_id=$1 AND accepted_at IS NULL AND withdrawn_at IS NULL AND expires_at>statement_timestamp()
		ORDER BY invited_at DESC
	`, a.FacilityID)
	if err != nil {
		return Reply{}, err
	}
	defer rows.Close()
	for rows.Next() {
		var i invitation
		if err := rows.Scan(&i.ID, &i.Email, &i.Name, &i.Role, &i.PracticeID, &i.InvitedAt, &i.ExpiresAt); err != nil {
			return Reply{}, err
		}
		invitations = append(invitations, i)
	}
	if err := rows.Err(); err != nil {
		return Reply{}, err
	}

	type practiceRef struct {
		ID        string `json:"id"`
		Reference string `json:"reference"`
	}
	practices := []practiceRef{}
	rows, err = tx.QueryContext(ctx, "SELECT id,reference FROM practice WHERE facility_id=$1 ORDER BY reference", a.FacilityID)
	if err != nil {
		return Reply{}, err
	}
	defer rows.Close()
	for rows.Next() {
		var p practiceRef
		if err := rows.Scan(&p.ID, &p.Reference); err != nil {
			return Reply{}, err
		}
		practices = append(practices, p)
	}
	if err := rows.Err(); err != nil {
		return Reply{}, err
	}
	if err := auditAccess(r, tx, a, "staff_membership", "allowed"); err != nil {
		return Reply{}, err
	}
	return Reply{Body: map[string]any{"members": members, "invitations": invitations, "practices": practices,
		"roles": assignableRoles, "selfId": a.StaffID}}, nil
}

type memberActionInput struct {
	Action     string  `json:"action"`
	Role       string  `json:"role,omitempty"`
	PracticeID *string `json:"practiceId,omitempty"`
	Name       string  `json:"name,omitempty"`
	Email      string  `json:"email,omitempty"`
}

// recordMemberAction assigns or removes a role, suspends or restores a member, or corrects their profile.
func recordMemberAction(r *http.Request, tx *sql.Tx, a Actor) (Reply, error) {
	memberID := strings.ToLower(r.PathValue("staff"))
	if !uuidPattern.MatchString(memberID) {
		return Reply{}, problem(http.StatusNotFound, "not_found")
	}
	var input memberActionInput
	if err := readCommandBody(r, &input); err != nil {
		return Reply{}, err
	}
	if input.PracticeID != nil {
		*input.PracticeID = strings.ToLower(*input.PracticeID)
		if !uuidPattern.MatchString(*input.PracticeID) {
			return Reply{}, problem(http.StatusBadRequest, "invalid_practice")
		}
	}
	intent := struct {
		Member string
		Input  memberActionInput
	}{memberID, input}
	return runSiteCommandWithGrant(r, tx, a, memberActionOperation, manageMembership, "staff", intent, func() (siteCommandResult, error) {
		ctx := r.Context()
		var err error
		switch input.Action {
		case "assign_role":
			_, err = tx.ExecContext(ctx, "SELECT assign_member_role($1,$2,$3,$4)", a.StaffID, memberID, input.Role, input.PracticeID)
		case "remove_role":
			_, err = tx.ExecContext(ctx, "SELECT remove_member_role($1,$2,$3)", a.StaffID, memberID, input.Role)
		case "suspend", "restore":
			_, err = tx.ExecContext(ctx, "SELECT set_member_active($1,$2,$3)", a.StaffID, memberID, input.Action == "restore")
		case "save_profile":
			name := strings.TrimSpace(input.Name)
			if name == "" || len(name) > 120 || len(input.Email) > 254 {
				return siteCommandResult{}, problem(http.StatusUnprocessableEntity, "invalid_profile")
			}
			_, err = tx.ExecContext(ctx, "SELECT save_member_profile($1,$2,$3,$4)", a.StaffID, memberID, name, input.Email)
		default:
			return siteCommandResult{}, problem(http.StatusBadRequest, "invalid_action")
		}
		if err != nil {
			return siteCommandResult{}, administrationError(err)
		}
		return siteCommandResult{target: memberID, body: map[string]any{"staffId": memberID, "action": input.Action}}, nil
	})
}

type inviteInput struct {
	Email      string  `json:"email"`
	Name       string  `json:"name"`
	Role       string  `json:"role"`
	PracticeID *string `json:"practiceId,omitempty"`
}

// inviteMember records the invitation and queues its email in the same transaction.
func (s *server) inviteMember(r *http.Request, tx *sql.Tx, a Actor) (Reply, error) {
	var input inviteInput
	if err := readCommandBody(r, &input); err != nil {
		return Reply{}, err
	}
	input.Email = strings.ToLower(strings.TrimSpace(input.Email))
	input.Name = strings.TrimSpace(input.Name)
	if !validEmail(input.Email) || input.Name == "" || len(input.Name) > 120 {
		return Reply{}, problem(http.StatusUnprocessableEntity, "invalid_invitation")
	}
	if input.PracticeID != nil {
		*input.PracticeID = strings.ToLower(*input.PracticeID)
		if !uuidPattern.MatchString(*input.PracticeID) {
			return Reply{}, problem(http.StatusBadRequest, "invalid_practice")
		}
	}
	return runSiteCommandWithGrant(r, tx, a, inviteMemberOperation, manageMembership, "staff_invitation", input, func() (siteCommandResult, error) {
		ctx := r.Context()
		var id string
		err := tx.QueryRowContext(ctx, "SELECT invite_member($1,$2,$3,$4,$5)", a.StaffID, input.Email, input.Name, input.Role, input.PracticeID).Scan(&id)
		if err != nil {
			return siteCommandResult{}, administrationError(err)
		}
		var inviter string
		if err := tx.QueryRowContext(ctx, `SELECT coalesce((SELECT display_name FROM staff_profile WHERE (facility_id,staff_id)=($1,$2)),$3)`,
			a.FacilityID, a.StaffID, a.Subject).Scan(&inviter); err != nil {
			return siteCommandResult{}, err
		}
		err = queueEmail(ctx, tx, a.FacilityID, "staff_invitation", id, emailInvitation, map[string]string{
			"to": input.Email, "name": input.Name, "role": input.Role, "inviter": inviter,
		})
		if err != nil {
			return siteCommandResult{}, err
		}
		return siteCommandResult{target: id, body: map[string]any{"invitationId": id, "email": input.Email}}, nil
	})
}

func withdrawInvitation(r *http.Request, tx *sql.Tx, a Actor) (Reply, error) {
	id := strings.ToLower(r.PathValue("invitation"))
	if !uuidPattern.MatchString(id) {
		return Reply{}, problem(http.StatusNotFound, "not_found")
	}
	return runSiteCommandWithGrant(r, tx, a, withdrawInviteOperation, manageMembership, "staff_invitation", id, func() (siteCommandResult, error) {
		if _, err := tx.ExecContext(r.Context(), "SELECT withdraw_invitation($1,$2)", a.StaffID, id); err != nil {
			return siteCommandResult{}, administrationError(err)
		}
		return siteCommandResult{target: id, body: map[string]any{"invitationId": id, "state": "withdrawn"}}, nil
	})
}

type auditRow struct {
	ID         string    `json:"id"`
	OccurredAt time.Time `json:"occurredAt"`
	StaffID    string    `json:"staffId"`
	Subject    string    `json:"subject"`
	Name       *string   `json:"name"`
	Purpose    string    `json:"purpose"`
	Action     string    `json:"action"`
	ObjectKind string    `json:"objectKind"`
	ObjectRef  string    `json:"objectRef"`
	Outcome    string    `json:"outcome"`
}

// readAuditLog pages newest first. The cursor is the last row's time and ID.
func readAuditLog(r *http.Request, tx *sql.Tx, a Actor) (Reply, error) {
	if err := requireFacilityCommand(r, tx, a, viewAudit); err != nil {
		return Reply{}, err
	}
	q := r.URL.Query()
	var beforeAt *time.Time
	var beforeID *string
	if cursor := q.Get("cursor"); cursor != "" {
		at, id, ok := strings.Cut(cursor, "_")
		parsed, err := time.Parse(time.RFC3339Nano, at)
		if !ok || err != nil || !uuidPattern.MatchString(id) {
			return Reply{}, problem(http.StatusBadRequest, "invalid_cursor")
		}
		beforeAt, beforeID = &parsed, &id
	}
	limit := 100
	if value := q.Get("limit"); value != "" {
		n, err := strconv.Atoi(value)
		if err != nil || n < 1 || n > 200 {
			return Reply{}, problem(http.StatusBadRequest, "invalid_limit")
		}
		limit = n
	}
	rows, err := tx.QueryContext(r.Context(), "SELECT * FROM read_audit($1,$2,$3,$4)", a.StaffID, beforeAt, beforeID, limit+1)
	if err != nil {
		return Reply{}, administrationError(err)
	}
	defer rows.Close()
	items := []auditRow{}
	for rows.Next() {
		var e auditRow
		if err := rows.Scan(&e.ID, &e.OccurredAt, &e.StaffID, &e.Subject, &e.Name, &e.Purpose, &e.Action, &e.ObjectKind, &e.ObjectRef, &e.Outcome); err != nil {
			return Reply{}, err
		}
		items = append(items, e)
	}
	if err := rows.Err(); err != nil {
		return Reply{}, err
	}
	var next *string
	if len(items) > limit {
		items = items[:limit]
		last := items[limit-1]
		cursor := last.OccurredAt.UTC().Format(time.RFC3339Nano) + "_" + last.ID
		next = &cursor
	}
	// Reading the audit trail is itself recorded.
	if err := auditAccess(r, tx, a, "audit_event", "allowed"); err != nil {
		return Reply{}, err
	}
	return Reply{Body: map[string]any{"items": items, "nextCursor": next}}, nil
}

// administrationError turns the SQL function's refusals into API problems.
func administrationError(err error) error {
	var pg *pgconn.PgError
	if !errors.As(err, &pg) {
		return err
	}
	switch pg.Code {
	case "42501":
		if strings.Contains(pg.Message, "own membership") {
			return problem(http.StatusForbidden, "own_membership")
		}
		return problem(http.StatusForbidden, "not_permitted")
	case "P0002":
		return problem(http.StatusNotFound, "not_found")
	case "22023", "23514", "23503":
		return problem(http.StatusUnprocessableEntity, "invalid_role")
	case "23505":
		return problem(http.StatusConflict, "already_member")
	}
	return err
}

func validEmail(value string) bool {
	local, domain, ok := strings.Cut(value, "@")
	return ok && local != "" && len(value) <= 254 && strings.Contains(domain, ".") &&
		!strings.ContainsAny(value, " \t\r\n<>,;\"") && !strings.Contains(domain, "@") &&
		!strings.HasPrefix(domain, ".") && !strings.HasSuffix(domain, ".")
}

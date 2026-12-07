package outbox

import (
	"context"
	"crypto/rand"
	"crypto/tls"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"mime"
	"net"
	"net/mail"
	"net/smtp"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/nyashahama/casebaton/internal/staff/core"
)

// Staff email goes through the outbox: the command that causes a message saves it in
// the same transaction, and a worker delivers it afterwards. Messages carry no patient
// details, only a prompt to sign in.

const (
	EmailInvitation = "email.invitation"
	EmailWork       = "email.work_waiting"
	// After this many failed attempts a message is quarantined for the operator.
	maxEmailAttempts = 8
)

// Email is one plain-text message to one recipient.
type Email struct {
	To, Subject, Text string
}

// Mailer delivers one message. Send must return an error unless the message was accepted.
type Mailer interface {
	Send(ctx context.Context, message Email) error
}

// Queue saves an email to the outbox in the caller's transaction, so it is sent only if the change
// that caused it commits.
func Queue(ctx context.Context, tx *sql.Tx, facility, aggregateKind, aggregateID, eventType string, payload map[string]string) error {
	data, err := json.Marshal(payload)
	if err != nil {
		return err
	}
	_, err = tx.ExecContext(ctx, `
		INSERT INTO outbox_event (facility_id,event_type,envelope_version,aggregate_kind,aggregate_id,aggregate_version,correlation_id,payload)
		VALUES ($1,$2,1,$3,$4,1,gen_random_uuid(),$5::jsonb)
	`, facility, eventType, aggregateKind, aggregateID, data)
	return err
}

var roleLabels = map[string]string{
	"theatre_clerk": "theatre clerk", "theatre_lead": "theatre manager", "hospital_booker": "hospital booker",
	"funding_liaison": "practice coordinator", "surgeon": "surgeon", "anaesthetist": "anaesthetist",
	"pharmacy": "pharmacy and stock", "finance_reviewer": "finance reviewer", "register_reviewer": "register reviewer",
	"report_reviewer":    "report reviewer",
	"site_administrator": "site administrator",
}

// RenderEmail turns a saved outbox payload into the message text. origin is the staff app's public URL.
func RenderEmail(eventType string, payload map[string]string, facility, origin string) (Email, error) {
	to := payload["to"]
	if !ValidAddress(to) {
		return Email{}, errors.New("outbox email has no valid recipient")
	}
	switch eventType {
	case EmailInvitation:
		role := roleLabels[payload["role"]]
		if role == "" {
			role = "staff member"
		}
		return Email{To: to, Subject: "You're invited to CaseBaton at " + facility, Text: fmt.Sprintf(
			"Hello %s,\n\n%s has invited you to join CaseBaton at %s as %s.\n\n"+
				"Sign in with your hospital account at:\n%s/auth/login\n\n"+
				"Use the account registered to %s. The invitation expires in 14 days.\n\n"+
				"If you weren't expecting this, you can ignore this email.\n",
			payload["name"], payload["inviter"], facility, role, origin, to)}, nil
	case EmailWork:
		count := payload["count"]
		noun := "items"
		if count == "1" {
			noun = "item"
		}
		return Email{To: to, Subject: fmt.Sprintf("CaseBaton: %s new %s of work for you", count, noun), Text: fmt.Sprintf(
			"Hello %s,\n\n%s new %s of work have been assigned to you at %s.\n\n"+
				"Open CaseBaton to see them:\n%s/\n\n"+
				"This email holds no patient details. Sign in to read the work.\n",
			payload["name"], count, noun, facility, origin)}, nil
	}
	return Email{}, fmt.Errorf("unknown email event %q", eventType)
}

// QueueWorkNotices saves one email per person who has been given new open work since
// their last notice. It returns how many notices it queued.
func QueueWorkNotices(ctx context.Context, db *sql.DB, facility string) (int, error) {
	tx, err := core.BeginFacility(ctx, db, facility)
	if err != nil {
		return 0, err
	}
	defer tx.Rollback()
	// One sweep at a time per facility, so a person never gets the same notice twice.
	if _, err := tx.ExecContext(ctx, "SELECT pg_advisory_xact_lock(hashtextextended('work-notices:' || $1::text, 0))", facility); err != nil {
		return 0, err
	}
	rows, err := tx.QueryContext(ctx, `
		SELECT p.staff_id,p.email,p.display_name,count(DISTINCT t.id),max(r.recorded_at)
		FROM staff_profile p
		JOIN staff s ON (s.facility_id,s.id)=(p.facility_id,p.staff_id) AND s.inactive_at IS NULL
		JOIN task_revision r ON r.facility_id=p.facility_id AND r.owner_staff_id=p.staff_id
		     AND r.recorded_at>p.work_noticed_until AND r.changed_by IS DISTINCT FROM p.staff_id
		JOIN work_task t ON (t.facility_id,t.id)=(r.facility_id,r.task_id) AND t.owner_staff_id=p.staff_id
		     AND t.state IN ('open','in_progress','awaiting_evidence')
		WHERE p.facility_id=$1 AND p.email IS NOT NULL
		GROUP BY p.staff_id,p.email,p.display_name
	`, facility)
	if err != nil {
		return 0, err
	}
	type notice struct {
		staff, email, name string
		count              int
		until              time.Time
	}
	var notices []notice
	for rows.Next() {
		var n notice
		if err := rows.Scan(&n.staff, &n.email, &n.name, &n.count, &n.until); err != nil {
			rows.Close()
			return 0, err
		}
		notices = append(notices, n)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return 0, err
	}
	for _, n := range notices {
		err := Queue(ctx, tx, facility, "staff", n.staff, EmailWork, map[string]string{
			"to": n.email, "name": n.name, "count": fmt.Sprint(n.count),
		})
		if err != nil {
			return 0, err
		}
		if _, err := tx.ExecContext(ctx, "UPDATE staff_profile SET work_noticed_until=$3 WHERE (facility_id,staff_id)=($1,$2)",
			facility, n.staff, n.until); err != nil {
			return 0, err
		}
	}
	return len(notices), tx.Commit()
}

type leasedEmail struct {
	eventID, attemptID, eventType string
	attempt                       int
	payload                       map[string]string
}

// DeliverNextEmail leases one pending email, sends it and records the attempt.
// It returns false when nothing is waiting.
func DeliverNextEmail(ctx context.Context, db *sql.DB, facility, origin string, mailer Mailer) (bool, error) {
	job, code, err := leaseEmail(ctx, db, facility)
	if err != nil || job == nil {
		return false, err
	}
	message, err := RenderEmail(job.eventType, job.payload, code, origin)
	if err == nil {
		send, cancel := context.WithTimeout(ctx, 30*time.Second)
		err = mailer.Send(send, message)
		cancel()
	}
	return true, finishEmail(ctx, db, facility, job, err)
}

func leaseEmail(ctx context.Context, db *sql.DB, facility string) (*leasedEmail, string, error) {
	tx, err := core.BeginFacility(ctx, db, facility)
	if err != nil {
		return nil, "", err
	}
	defer tx.Rollback()
	var notifier, code string
	err = tx.QueryRowContext(ctx, `
		SELECT s.id,f.code FROM staff s JOIN facility f ON f.id=s.facility_id
		WHERE s.facility_id=$1 AND s.issuer='urn:casebaton:service' AND s.subject='notifier' AND s.inactive_at IS NULL
	`, facility).Scan(&notifier, &code)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, "", errors.New("the notifier service identity is missing; reapply migrations or provisioning")
	}
	if err != nil {
		return nil, "", err
	}
	// A worker that stopped mid-send leaves its lease to expire. The message may or may not have gone.
	if _, err := tx.ExecContext(ctx, `
		WITH expired AS (
			UPDATE outbox_event SET state='pending',lease_owner=NULL,lease_until=NULL
			WHERE facility_id=$1 AND state='leased' AND lease_until<clock_timestamp() AND event_type LIKE 'email.%'
			RETURNING id
		)
		UPDATE delivery_attempt SET ended_at=clock_timestamp(),outcome='ambiguous'
		WHERE facility_id=$1 AND ended_at IS NULL AND event_id IN (SELECT id FROM expired)
	`, facility); err != nil {
		return nil, "", err
	}
	job := &leasedEmail{}
	var payload []byte
	err = tx.QueryRowContext(ctx, `
		SELECT id,event_type,payload FROM outbox_event
		WHERE facility_id=$1 AND state='pending' AND available_at<=clock_timestamp() AND event_type LIKE 'email.%'
		ORDER BY available_at,id LIMIT 1 FOR UPDATE SKIP LOCKED
	`, facility).Scan(&job.eventID, &job.eventType, &payload)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, code, tx.Commit()
	}
	if err != nil {
		return nil, "", err
	}
	if err := json.Unmarshal(payload, &job.payload); err != nil {
		return nil, "", err
	}
	if _, err := tx.ExecContext(ctx, `
		UPDATE outbox_event SET state='leased',lease_owner=$3,lease_until=clock_timestamp()+interval '2 minutes'
		WHERE (facility_id,id)=($1,$2)
	`, facility, job.eventID, notifier); err != nil {
		return nil, "", err
	}
	err = tx.QueryRowContext(ctx, `
		INSERT INTO delivery_attempt (facility_id,event_id,attempt_number,outcome)
		SELECT $1,$2,coalesce(max(attempt_number),0)+1,'started' FROM delivery_attempt WHERE (facility_id,event_id)=($1,$2)
		RETURNING id,attempt_number
	`, facility, job.eventID).Scan(&job.attemptID, &job.attempt)
	if err != nil {
		return nil, "", err
	}
	return job, code, tx.Commit()
}

func finishEmail(ctx context.Context, db *sql.DB, facility string, job *leasedEmail, sendErr error) error {
	// Record the result even if the caller is shutting down.
	ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 10*time.Second)
	defer cancel()
	tx, err := core.BeginFacility(ctx, db, facility)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	outcome, state, ref := "delivered", "done", "accepted"
	if sendErr != nil {
		outcome, state, ref = "failed", "pending", emailFailureRef(sendErr)
		if job.attempt >= maxEmailAttempts {
			state = "quarantined"
		}
	}
	if _, err := tx.ExecContext(ctx, `
		UPDATE delivery_attempt SET ended_at=clock_timestamp(),outcome=$3,result_ref=$4 WHERE (facility_id,id)=($1,$2)
	`, facility, job.attemptID, outcome, ref); err != nil {
		return err
	}
	// Retry after 1, 4, 9, 16 ... minutes.
	if _, err := tx.ExecContext(ctx, `
		UPDATE outbox_event SET state=$3,lease_owner=NULL,lease_until=NULL,
		       available_at=CASE WHEN $3='pending' THEN clock_timestamp()+make_interval(mins=>$4::int*$4::int) ELSE available_at END
		WHERE (facility_id,id)=($1,$2)
	`, facility, job.eventID, state, job.attempt); err != nil {
		return err
	}
	if err := tx.Commit(); err != nil {
		return err
	}
	if sendErr != nil {
		return fmt.Errorf("email attempt %d failed (%s)", job.attempt, ref)
	}
	return nil
}

// A short failure class for the attempt record. Server replies can echo addresses, so keep them out.
func emailFailureRef(err error) string {
	var netErr net.Error
	switch {
	case errors.As(err, &netErr) && netErr.Timeout():
		return "timeout"
	case strings.Contains(err.Error(), "recipient"):
		return "recipient"
	case strings.Contains(err.Error(), "auth"):
		return "authentication"
	case strings.Contains(err.Error(), "outbox email"), strings.Contains(err.Error(), "unknown email"):
		return "invalid_message"
	}
	return "send_failed"
}

// SMTPMailer submits mail to a provider's submission port. Port 465 uses TLS from the
// first byte. Any other port must offer STARTTLS, except a mail catcher on loopback.
type SMTPMailer struct {
	Addr, Username, Password string
	From                     mail.Address
}

func (m SMTPMailer) Send(ctx context.Context, message Email) error {
	host, port, err := net.SplitHostPort(m.Addr)
	if err != nil {
		return err
	}
	dialer := net.Dialer{Timeout: 15 * time.Second}
	var conn net.Conn
	if port == "465" {
		conn, err = (&tls.Dialer{NetDialer: &dialer, Config: &tls.Config{ServerName: host, MinVersion: tls.VersionTLS12}}).DialContext(ctx, "tcp", m.Addr)
	} else {
		conn, err = dialer.DialContext(ctx, "tcp", m.Addr)
	}
	if err != nil {
		return err
	}
	if deadline, ok := ctx.Deadline(); ok {
		_ = conn.SetDeadline(deadline)
	}
	client, err := smtp.NewClient(conn, host)
	if err != nil {
		conn.Close()
		return err
	}
	defer client.Close()
	if port != "465" {
		if ok, _ := client.Extension("STARTTLS"); ok {
			if err := client.StartTLS(&tls.Config{ServerName: host, MinVersion: tls.VersionTLS12}); err != nil {
				return err
			}
		} else if ip := net.ParseIP(host); host != "localhost" && (ip == nil || !ip.IsLoopback()) {
			return errors.New("the mail server does not offer STARTTLS")
		}
	}
	if m.Username != "" {
		if err := client.Auth(smtp.PlainAuth("", m.Username, m.Password, host)); err != nil {
			return fmt.Errorf("auth: %w", err)
		}
	}
	if err := client.Mail(m.From.Address); err != nil {
		return err
	}
	if err := client.Rcpt(message.To); err != nil {
		return fmt.Errorf("recipient: %w", err)
	}
	w, err := client.Data()
	if err != nil {
		return err
	}
	if _, err := w.Write(formatEmail(m.From, message)); err != nil {
		return err
	}
	if err := w.Close(); err != nil {
		return err
	}
	return client.Quit()
}

// DirectoryMailer writes each message to a file. The local rehearsal uses it instead of a mail server.
type DirectoryMailer struct {
	Dir  string
	From mail.Address
}

func (m DirectoryMailer) Send(_ context.Context, message Email) error {
	name := time.Now().UTC().Format("20060102T150405.000000000Z") + "-" + rand.Text()[:8] + ".eml"
	return os.WriteFile(filepath.Join(m.Dir, name), formatEmail(m.From, message), 0o600)
}

func formatEmail(from mail.Address, message Email) []byte {
	var b strings.Builder
	header := func(key, value string) { b.WriteString(key + ": " + value + "\r\n") }
	header("From", from.String())
	header("To", message.To)
	header("Subject", mime.QEncoding.Encode("utf-8", message.Subject))
	header("Date", time.Now().Format(time.RFC1123Z))
	domain := "casebaton.invalid"
	if _, d, ok := strings.Cut(from.Address, "@"); ok {
		domain = d
	}
	header("Message-ID", "<"+rand.Text()+"@"+domain+">")
	header("MIME-Version", "1.0")
	header("Content-Type", "text/plain; charset=utf-8")
	header("Content-Transfer-Encoding", "8bit")
	header("Auto-Submitted", "auto-generated")
	b.WriteString("\r\n")
	b.WriteString(strings.ReplaceAll(strings.ReplaceAll(message.Text, "\r\n", "\n"), "\n", "\r\n"))
	return []byte(b.String())
}

func ValidAddress(value string) bool {
	local, domain, ok := strings.Cut(value, "@")
	return ok && local != "" && len(value) <= 254 && strings.Contains(domain, ".") &&
		!strings.ContainsAny(value, " \t\r\n<>,;\"") && !strings.Contains(domain, "@") &&
		!strings.HasPrefix(domain, ".") && !strings.HasSuffix(domain, ".")
}

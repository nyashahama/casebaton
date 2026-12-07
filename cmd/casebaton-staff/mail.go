//go:build staffui

package main

import (
	"context"
	"database/sql"
	"errors"
	"io"
	"log"
	"net"
	"net/mail"
	"os"
	"strings"
	"time"

	"github.com/nyashahama/casebaton/internal/staff/outbox"
)

// configureMailer chooses how staff email leaves the service.
//
//   - CASEBATON_SMTP_ADDR (host:port) sends through a mail provider. Port 465 uses TLS
//     immediately; other ports must offer STARTTLS. CASEBATON_SMTP_USERNAME and an
//     owner-only CASEBATON_SMTP_PASSWORD_FILE authenticate. CASEBATON_MAIL_FROM is the sender.
//   - dir writes each message to a file instead. The rehearsal uses .casebaton/mail.
//
// With neither, messages wait in the outbox until email is configured.
func configureMailer(dir string) (outbox.Mailer, error) {
	from := mail.Address{Name: "CaseBaton", Address: "no-reply@casebaton.invalid"}
	if value := os.Getenv("CASEBATON_MAIL_FROM"); value != "" {
		parsed, err := mail.ParseAddress(value)
		if err != nil {
			return nil, errors.New("CASEBATON_MAIL_FROM must be an address such as \"CaseBaton <no-reply@example.com>\"")
		}
		from = *parsed
	}
	addr := os.Getenv("CASEBATON_SMTP_ADDR")
	switch {
	case addr != "" && dir != "":
		return nil, errors.New("choose either SMTP delivery or a mail directory")
	case addr != "":
		if _, _, err := net.SplitHostPort(addr); err != nil {
			return nil, errors.New("CASEBATON_SMTP_ADDR must be host:port")
		}
		if os.Getenv("CASEBATON_MAIL_FROM") == "" {
			return nil, errors.New("set CASEBATON_MAIL_FROM to an address on your mail domain")
		}
		m := outbox.SMTPMailer{Addr: addr, Username: os.Getenv("CASEBATON_SMTP_USERNAME"), From: from}
		if m.Username != "" {
			password, err := readSecretFile(os.Getenv("CASEBATON_SMTP_PASSWORD_FILE"))
			if err != nil {
				return nil, errors.New("CASEBATON_SMTP_PASSWORD_FILE must name an owner-only file with the SMTP password")
			}
			m.Password = password
		}
		return m, nil
	case dir != "":
		info, err := os.Stat(dir)
		if err != nil || !info.IsDir() || info.Mode().Perm()&0077 != 0 {
			return nil, errors.New("the mail directory must exist with mode 0700")
		}
		return outbox.DirectoryMailer{Dir: dir, From: from}, nil
	}
	return nil, nil
}

func readSecretFile(path string) (string, error) {
	f, err := os.Open(path)
	if err != nil {
		return "", err
	}
	defer f.Close()
	info, err := f.Stat()
	if err != nil || !info.Mode().IsRegular() || info.Mode().Perm()&0077 != 0 || info.Size() > 4096 {
		return "", errors.New("use an owner-only secret file")
	}
	data, err := io.ReadAll(io.LimitReader(f, 4097))
	if err != nil {
		return "", err
	}
	return strings.TrimSpace(string(data)), nil
}

// sendEmail queues work notices once a minute and delivers waiting messages as they arrive.
func sendEmail(ctx context.Context, db *sql.DB, site, origin string, mailer outbox.Mailer) {
	lastSweep := time.Time{}
	for ctx.Err() == nil {
		if time.Since(lastSweep) > time.Minute {
			lastSweep = time.Now()
			sweep, cancel := context.WithTimeout(ctx, 10*time.Second)
			if _, err := outbox.QueueWorkNotices(sweep, db, site); err != nil && ctx.Err() == nil {
				log.Printf("work notice sweep will retry (%T)", err)
			}
			cancel()
		}
		sent, err := outbox.DeliverNextEmail(ctx, db, site, origin, mailer)
		if err != nil && ctx.Err() == nil {
			log.Printf("email delivery: %v", err)
		}
		if sent && err == nil {
			continue
		}
		select {
		case <-ctx.Done():
			return
		case <-time.After(5 * time.Second):
		}
	}
}

//go:build staffui

// casebaton-staff serves an isolated rehearsal or an explicitly configured facility.
package main

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"log"
	"net"
	"net/http"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/stdlib"

	"github.com/nyashahama/casebaton/internal/staff"
	"github.com/nyashahama/casebaton/internal/staff/offers"
	"github.com/nyashahama/casebaton/internal/staff/sources"
	"github.com/nyashahama/casebaton/staffweb"
)

func main() {
	if err := run(); err != nil {
		log.Print(err)
		os.Exit(1)
	}
}

func run() error {
	facility := flag.String("facility", "", "provisioned facility UUID for federated sign-in")
	addr := flag.String("listen", "127.0.0.1:8090", "loopback listen address")
	credentials := flag.String("accounts", "", "private rehearsal account file")
	journalPath := flag.String("booking-journal", "", "private effect journal on independent storage")
	mailDir := flag.String("mail-dir", "", "write staff email to this mode-0700 directory instead of sending it")
	flag.Parse()
	host, _, err := net.SplitHostPort(*addr)
	if err != nil || !net.ParseIP(host).IsLoopback() {
		return errors.New("choose a loopback IP and port")
	}
	cfg, err := pgx.ParseConfig("")
	if err != nil {
		return errors.New("invalid PostgreSQL settings")
	}
	if *facility != "" {
		for _, key := range []string{"PGHOST", "PGPORT", "PGDATABASE", "PGUSER"} {
			if os.Getenv(key) == "" || os.Getenv("PGSERVICE") != "" {
				return errors.New("set the facility PostgreSQL target explicitly")
			}
		}
		if err := facilityDatabaseConfig(cfg); err != nil {
			return err
		}
	}
	db := stdlib.OpenDB(*cfg)
	defer db.Close()
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	startup, cancelStartup := context.WithTimeout(ctx, 15*time.Second)
	defer cancelStartup()
	site, err := configureSite(startup, db, cfg, *facility, *credentials, *journalPath)
	if err != nil {
		return err
	}
	if err := db.PingContext(startup); err != nil {
		return errors.New("cannot open the configured database with the service login")
	}
	if *journalPath != "" {
		journal, err := offers.OpenBookingJournal(*journalPath)
		if err != nil {
			return fmt.Errorf("open booking journal: %w", err)
		}
		defer journal.Close()
		site.BookingJournal = journal
	}
	mailer, err := configureMailer(*mailDir)
	if err != nil {
		return err
	}
	listener, err := net.Listen("tcp", *addr)
	if err != nil {
		return err
	}
	defer listener.Close()
	srv := http.Server{Handler: staff.Handler(db, site, staffweb.Files()), ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 30 * time.Second, WriteTimeout: 40 * time.Second, IdleTimeout: time.Minute}
	// The worker resumes imports saved by an earlier run of this process.
	done := make(chan struct{})
	go func() { defer close(done); work(ctx, db, site.FacilityID) }()
	// Offer deadlines keep running when an import takes a long time.
	expiryDone := make(chan struct{})
	go func() { defer close(expiryDone); expireOffers(ctx, db, site.FacilityID) }()
	// Staff email leaves through the outbox. Links point at the public origin, or the local listener.
	mailDone := make(chan struct{})
	if mailer == nil {
		close(mailDone)
		log.Print("staff email is not configured; invitations and notices wait in the outbox")
	} else {
		origin := "http://" + listener.Addr().String()
		if site.Login != nil {
			origin = strings.TrimSuffix(os.Getenv("CASEBATON_PUBLIC_ORIGIN"), "/")
		}
		go func() { defer close(mailDone); sendEmail(ctx, db, site.FacilityID, origin, mailer) }()
	}
	go func() {
		<-ctx.Done()
		shutdown, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		_ = srv.Shutdown(shutdown)
	}()
	if site.Login == nil {
		fmt.Printf("Staff rehearsal at http://%s/\n", listener.Addr())
	} else {
		fmt.Printf("Facility staff service listening on %s\n", listener.Addr())
	}
	err = srv.Serve(listener)
	stop()
	<-done
	<-expiryDone
	<-mailDone
	if errors.Is(err, http.ErrServerClosed) {
		return nil
	}
	return err
}

func localAccounts(path string) (map[string]string, error) {
	f, err := os.Open(path)
	if err != nil {
		return nil, errors.New("open the private credentials with make staff-accounts")
	}
	defer f.Close()
	info, err := f.Stat()
	if err != nil || !info.Mode().IsRegular() || info.Mode().Perm() != 0600 {
		return nil, errors.New("the rehearsal account file must have mode 0600")
	}
	var accounts map[string]string
	if err := json.NewDecoder(f).Decode(&accounts); err != nil || accounts["clerk"] == "" || accounts["liaison"] == "" {
		return nil, errors.New("invalid rehearsal account file")
	}
	return accounts, nil
}

func work(ctx context.Context, db *sql.DB, site string) {
	for ctx.Err() == nil {
		processed, err := sources.ProcessNextImport(ctx, db, site)
		if err == nil && processed {
			continue
		}
		delay := 300 * time.Millisecond
		if err != nil && ctx.Err() == nil {
			log.Printf("import worker will retry (%T)", err)
			delay = 2 * time.Second
		}
		select {
		case <-ctx.Done():
			return
		case <-time.After(delay):
		}
	}
}

func expireOffers(ctx context.Context, db *sql.DB, site string) {
	ticker := time.NewTicker(time.Second)
	defer ticker.Stop()
	for ctx.Err() == nil {
		sweep, cancel := context.WithTimeout(ctx, 5*time.Second)
		_, err := offers.ExpireDueOffers(sweep, db, site)
		cancel()
		if err != nil && ctx.Err() == nil {
			log.Printf("offer expiry worker will retry (%T)", err)
		}
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		}
	}
}

//go:build staffui

// casebaton-staff serves the two-account rehearsal on the local computer.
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
	"path/filepath"
	"syscall"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/stdlib"
	"github.com/nyashahama/casebaton/internal/staff"
	"github.com/nyashahama/casebaton/staffweb"
)

func main() {
	if err := run(); err != nil {
		log.Print(err)
		os.Exit(1)
	}
}

func run() error {
	addr := flag.String("listen", "127.0.0.1:8090", "loopback address for the staff rehearsal")
	credentials := flag.String("accounts", "", "private rehearsal account file")
	journalPath := flag.String("booking-journal", "", "private rehearsal effect journal outside the database")
	flag.Parse()
	host, _, err := net.SplitHostPort(*addr)
	if err != nil || !net.ParseIP(host).IsLoopback() {
		return errors.New("choose a loopback IP and port")
	}
	accounts, err := localAccounts(*credentials)
	if err != nil {
		return err
	}
	cfg, err := pgx.ParseConfig("")
	if err != nil {
		return errors.New("invalid rehearsal database settings")
	}
	if !filepath.IsAbs(cfg.Host) || cfg.Database != "casebaton_rehearsal" || cfg.User != "casebaton_app" || len(cfg.Fallbacks) > 0 {
		return errors.New("use the checkout's private socket and rehearsal database with casebaton_app")
	}
	db := stdlib.OpenDB(*cfg)
	defer db.Close()
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	if err := db.PingContext(ctx); err != nil {
		return errors.New("cannot open the rehearsal database with the service login")
	}
	site := staff.LocalSite{FacilityID: "00000000-0000-4000-8000-000000000001", FacilityCode: "F1", SessionRef: "S11", Accounts: accounts}
	if *journalPath != "" {
		journal, err := staff.OpenBookingJournal(*journalPath)
		if err != nil {
			return fmt.Errorf("open rehearsal booking journal: %w", err)
		}
		defer journal.Close()
		site.BookingJournal = journal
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
	go func() {
		<-ctx.Done()
		shutdown, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		_ = srv.Shutdown(shutdown)
	}()
	fmt.Printf("Staff rehearsal at http://%s/staff\n", listener.Addr())
	err = srv.Serve(listener)
	stop()
	<-done
	<-expiryDone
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
		processed, err := staff.ProcessNextImport(ctx, db, site)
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
		_, err := staff.ExpireDueOffers(sweep, db, site)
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

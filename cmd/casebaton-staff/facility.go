//go:build staffui

package main

import (
	"context"
	"database/sql"
	"errors"
	"io"
	"os"
	"path/filepath"
	"strings"

	"github.com/jackc/pgx/v5"

	"github.com/nyashahama/casebaton/internal/staff"
)

// The reverse proxy terminates HTTPS. Both modes listen only on a loopback IP.
func configureSite(ctx context.Context, db *sql.DB, cfg *pgx.ConnConfig, id, accounts, journal string) (staff.Site, error) {
	if id == "" {
		if !filepath.IsAbs(cfg.Host) || cfg.Database != "casebaton_rehearsal" || cfg.User != "casebaton_app" || len(cfg.Fallbacks) > 0 {
			return staff.Site{}, errors.New("use the checkout's private socket and rehearsal database with casebaton_app")
		}
		passwords, err := localAccounts(accounts)
		return staff.Site{FacilityID: "00000000-0000-4000-8000-000000000001", FacilityCode: "F1", SessionRef: "S11", Accounts: passwords}, err
	}
	if accounts != "" || journal == "" {
		return staff.Site{}, errors.New("facility mode requires an independent booking journal and federated login")
	}
	if err := facilityDatabaseConfig(cfg); err != nil {
		return staff.Site{}, err
	}
	issuer := os.Getenv("CASEBATON_OIDC_ISSUER")
	code, err := facilityCode(ctx, db, id, issuer)
	if err != nil {
		return staff.Site{}, err
	}
	secretFile := os.Getenv("CASEBATON_OIDC_CLIENT_SECRET_FILE")
	f, err := os.Open(secretFile)
	if err != nil {
		return staff.Site{}, errors.New("open the private OIDC client secret file")
	}
	defer f.Close()
	info, err := f.Stat()
	if err != nil || !info.Mode().IsRegular() || info.Mode().Perm()&0077 != 0 || info.Size() > 16384 {
		return staff.Site{}, errors.New("use an owner-only OIDC client secret file")
	}
	secret, err := io.ReadAll(io.LimitReader(f, 16385))
	if err != nil || len(secret) > 16384 {
		return staff.Site{}, errors.New("read the OIDC client secret")
	}
	login, err := staff.NewFacilityLogin(ctx, staff.OIDCConfig{Origin: os.Getenv("CASEBATON_PUBLIC_ORIGIN"), Issuer: issuer,
		ClientID: os.Getenv("CASEBATON_OIDC_CLIENT_ID"), ClientSecret: strings.TrimSpace(string(secret)), RequiredACR: os.Getenv("CASEBATON_OIDC_REQUIRED_ACR")}, nil)
	return staff.Site{FacilityID: id, FacilityCode: code, Login: login}, err
}

func facilityDatabaseConfig(cfg *pgx.ConnConfig) error {
	if cfg.Database == "" || cfg.Database == "casebaton_rehearsal" || cfg.User == "" || len(cfg.Fallbacks) > 0 {
		return errors.New("configure one explicit facility database and service login")
	}
	if !filepath.IsAbs(cfg.Host) && (cfg.TLSConfig == nil || cfg.TLSConfig.InsecureSkipVerify || cfg.TLSConfig.ServerName == "") {
		return errors.New("connect to the facility database through a private socket or TLS with verify-full")
	}
	return nil
}

// Check the current login as well as the requested facility before serving any requests.
func facilityCode(ctx context.Context, db *sql.DB, id, issuer string) (string, error) {
	tx, err := db.BeginTx(ctx, &sql.TxOptions{ReadOnly: true})
	if err != nil {
		return "", err
	}
	defer tx.Rollback()
	if _, err := tx.ExecContext(ctx, "SELECT set_config('app.facility',$1,true)", id); err != nil {
		return "", err
	}
	var code string
	err = tx.QueryRowContext(ctx, `SELECT f.code FROM casebaton.facility f JOIN casebaton.site_control c ON c.facility_id=f.id
        WHERE f.id=$1 AND EXISTS(SELECT FROM casebaton.staff s WHERE s.facility_id=f.id AND s.issuer=$2 AND s.principal_kind='staff' AND s.inactive_at IS NULL)
        AND NOT EXISTS (SELECT FROM pg_roles r WHERE pg_has_role(current_user,r.oid,'MEMBER')
           AND (r.rolsuper OR r.rolbypassrls OR r.rolcreaterole OR r.rolname IN ('pg_read_all_data','pg_write_all_data')))
        AND NOT has_schema_privilege(current_user,'casebaton','CREATE')
        AND NOT has_table_privilege(current_user,'casebaton.staff_grant','INSERT')`, id, issuer).Scan(&code)
	if err != nil {
		return "", errors.New("use a provisioned facility, an issuer with active staff, and an unprivileged service login")
	}
	return code, tx.Commit()
}

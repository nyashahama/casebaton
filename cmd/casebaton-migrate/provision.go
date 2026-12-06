package main

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"io"
	"net/url"
	"os"
	"strings"
	"time"

	"github.com/nyashahama/casebaton/db"
)

type grantProfile struct {
	Subject, Role, Scope, Target string
	Capabilities                 []string
}

type facilityProfile struct {
	FacilityID, Code, Timezone, Issuer, ApprovedBy, ApprovalRef string
	Rules                                                       map[string]json.RawMessage
	Staff, Practices                                            []string
	Resources                                                   []struct{ Kind, Ref string }
	Sources                                                     []struct {
		Namespace, Epoch, Owner, Deputy string
		MaxAgeMinutes                   int
	}
	Grants []grantProfile
	// Profiles name staff and give the address used for staff email. Optional.
	Profiles           []struct{ Subject, Name, Email string }
	FundingAuthorities []struct {
		Source, Issuer string
		MaxAgeMinutes  int
	}
}

func provision(ctx context.Context, database *sql.DB, path string) error {
	var input io.Reader = os.Stdin
	if path != "-" {
		f, err := os.Open(path)
		if err != nil {
			return err
		}
		defer f.Close()
		input = f
	}
	const maxProfile = 1 << 20
	raw, err := io.ReadAll(io.LimitReader(input, maxProfile+1))
	if err != nil {
		return err
	}
	if len(raw) > maxProfile || !json.Valid(raw) {
		return errors.New("expected a JSON site profile of at most one MiB")
	}
	var p facilityProfile
	decoder := json.NewDecoder(strings.NewReader(string(raw)))
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(&p); err != nil {
		return err
	}
	u, err := url.Parse(p.Issuer)
	if err != nil || u.Scheme != "https" || u.Hostname() == "" || u.User != nil || u.RawQuery != "" || u.Fragment != "" ||
		p.FacilityID == "" || strings.TrimSpace(p.ApprovalRef) == "" || strings.TrimSpace(p.Code) == "" || p.Rules == nil ||
		len(p.Staff) == 0 || len(p.Sources) == 0 || len(p.Practices) == 0 || len(p.Resources) == 0 || len(p.Grants) == 0 {
		return errors.New("site profile requires identifiers, HTTPS issuer, approval, staff, sources, resources, practices, grants and policy rules")
	}
	for _, source := range p.Sources {
		if source.MaxAgeMinutes <= 0 || source.Epoch == "" {
			return errors.New("each source requires an approved epoch and positive freshness limit")
		}
	}
	for _, g := range p.Grants {
		if len(g.Capabilities) == 0 || (g.Scope != "source" && g.Scope != "practice" && g.Scope != "facility") || (g.Scope == "facility") != (g.Target == "") {
			return errors.New("name capabilities and the matching facility, source or practice grant scope")
		}
	}
	if _, err := time.LoadLocation(p.Timezone); err != nil {
		return errors.New("unknown site timezone")
	}
	tx, err := database.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if _, err = tx.ExecContext(ctx, `SELECT set_config('app.facility',$1,true),set_config('casebaton.site_profile',$2,true),
        set_config('search_path','casebaton,pg_catalog',true)`, p.FacilityID, string(raw)); err != nil {
		return err
	}
	if _, err = tx.ExecContext(ctx, db.ProvisionSite); err != nil {
		return err
	}
	return tx.Commit()
}

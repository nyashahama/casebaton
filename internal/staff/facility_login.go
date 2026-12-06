package staff

import (
	"context"
	"crypto/rand"
	"crypto/subtle"
	"database/sql"
	"errors"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/coreos/go-oidc/v3/oidc"
	"golang.org/x/oauth2"
)

// OIDCConfig is approved for one facility and one HTTPS browser origin.
// RequiredACR is the issuer's authentication class for facility-approved MFA.
type OIDCConfig struct {
	Origin, Issuer, ClientID, ClientSecret, RequiredACR string
}

type FacilityLogin struct {
	host, issuer, acr string
	client            *http.Client
	oauth             oauth2.Config
	verifier          *oidc.IDTokenVerifier
}

func httpsEndpoint(value string) (*url.URL, error) {
	u, err := url.Parse(value)
	if err != nil || u.Scheme != "https" || u.Hostname() == "" || u.User != nil || u.RawQuery != "" || u.ForceQuery || u.Fragment != "" {
		return nil, errors.New("expected an absolute HTTPS URL")
	}
	return u, nil
}

func NewFacilityLogin(ctx context.Context, c OIDCConfig, client *http.Client) (*FacilityLogin, error) {
	origin, err := httpsEndpoint(c.Origin)
	if err != nil || (origin.Path != "" && origin.Path != "/") || c.ClientID == "" || c.ClientSecret == "" || strings.TrimSpace(c.RequiredACR) == "" {
		return nil, errors.New("configure a facility HTTPS origin, OIDC client and required authentication class")
	}
	if _, err := httpsEndpoint(c.Issuer); err != nil {
		return nil, errors.New("configure an HTTPS OIDC issuer")
	}
	if client == nil {
		client = &http.Client{Timeout: 10 * time.Second}
	}
	// Discovery, token exchange and signing keys must stay on the authenticated
	// HTTPS endpoint. In particular a redirect must never forward client credentials.
	backchannel := *client
	backchannel.CheckRedirect = func(_ *http.Request, _ []*http.Request) error { return http.ErrUseLastResponse }
	client = &backchannel
	ctx = oidc.ClientContext(ctx, client)
	provider, err := oidc.NewProvider(ctx, c.Issuer)
	if err != nil {
		return nil, errors.New("cannot discover configured facility identity provider")
	}
	ep := provider.Endpoint()
	var metadata struct {
		KeysURL string `json:"jwks_uri"`
	}
	if err := provider.Claims(&metadata); err != nil {
		return nil, err
	}
	for _, endpoint := range []string{ep.AuthURL, ep.TokenURL, metadata.KeysURL} {
		if _, err := httpsEndpoint(endpoint); err != nil {
			return nil, errors.New("facility identity provider endpoints must use HTTPS")
		}
	}
	return &FacilityLogin{host: origin.Host, issuer: c.Issuer, acr: c.RequiredACR, client: client,
		verifier: provider.VerifierContext(ctx, &oidc.Config{ClientID: c.ClientID}),
		oauth: oauth2.Config{ClientID: c.ClientID, ClientSecret: c.ClientSecret, Endpoint: ep,
			Scopes: []string{oidc.ScopeOpenID}, RedirectURL: "https://" + origin.Host + "/auth/callback"}}, nil
}

const loginCookie = "__Host-casebaton_login"
const facilitySignInPath = "/auth/login"

func challengeCookie(value string, maxAge int) *http.Cookie {
	// The provider redirects with a top-level GET. Strict cookies would lose this browser binding.
	return &http.Cookie{Name: loginCookie, Value: value, Path: "/", MaxAge: maxAge, HttpOnly: true, Secure: true, SameSite: http.SameSiteLaxMode}
}

func (s *server) startFacilityLogin(w http.ResponseWriter, r *http.Request) {
	state, nonce, verifier := rand.Text(), rand.Text(), oauth2.GenerateVerifier()
	tx, err := beginFacility(r.Context(), s.db, s.site.FacilityID)
	if err != nil {
		sendError(w, err, r.Pattern)
		return
	}
	defer tx.Rollback()
	if _, err = tx.ExecContext(r.Context(), "DELETE FROM staff_login_challenge WHERE facility_id=$1 AND expires_at<=clock_timestamp()", s.site.FacilityID); err == nil {
		_, err = tx.ExecContext(r.Context(), `INSERT INTO staff_login_challenge(facility_id,state_digest,browser_digest,nonce)
            VALUES($1,$2,$3,$4)`, s.site.FacilityID, digest(state), digest(verifier), nonce)
	}
	if err == nil {
		err = tx.Commit()
	}
	if err != nil {
		sendError(w, err, r.Pattern)
		return
	}
	login := s.site.Login
	destination := login.oauth.AuthCodeURL(state, oidc.Nonce(nonce), oauth2.S256ChallengeOption(verifier), oauth2.SetAuthURLParam("acr_values", login.acr))
	http.SetCookie(w, challengeCookie(verifier, 300))
	http.Redirect(w, r, destination, http.StatusSeeOther)
}

// Consume the browser-bound challenge before contacting the provider. A lost
// token exchange or a second callback must start a new login.
func (s *server) consumeChallenge(ctx context.Context, state, verifier string) (string, error) {
	tx, err := beginFacility(ctx, s.db, s.site.FacilityID)
	if err != nil {
		return "", err
	}
	defer tx.Rollback()
	var nonce string
	err = tx.QueryRowContext(ctx, `DELETE FROM staff_login_challenge
        WHERE facility_id=$1 AND state_digest=$2 AND browser_digest=$3 AND expires_at>clock_timestamp() RETURNING nonce`,
		s.site.FacilityID, digest(state), digest(verifier)).Scan(&nonce)
	if errors.Is(err, sql.ErrNoRows) {
		return "", problem(401, "invalid_login")
	}
	if err != nil {
		return "", err
	}
	return nonce, tx.Commit()
}

func (l *FacilityLogin) identity(ctx context.Context, code, verifier, nonce string) (*oidc.IDToken, error) {
	ctx = oidc.ClientContext(ctx, l.client)
	exchange, err := l.oauth.Exchange(ctx, code, oauth2.VerifierOption(verifier))
	if err != nil {
		return nil, problem(401, "invalid_login")
	}
	raw, _ := exchange.Extra("id_token").(string)
	token, err := l.verifier.Verify(ctx, raw)
	if err != nil || token.Subject == "" || subtle.ConstantTimeCompare([]byte(token.Nonce), []byte(nonce)) != 1 {
		return nil, problem(401, "invalid_login")
	}
	var claims struct {
		ACR             string `json:"acr"`
		AuthorizedParty string `json:"azp"`
	}
	if err := token.Claims(&claims); err != nil || claims.ACR != l.acr ||
		((len(token.Audience) > 1 || claims.AuthorizedParty != "") && claims.AuthorizedParty != l.oauth.ClientID) {
		return nil, problem(401, "invalid_login")
	}
	return token, nil
}

func (s *server) finishFacilityLogin(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	browser, err := r.Cookie(loginCookie)
	if err != nil || len(browser.Value) != 43 || len(q["state"]) != 1 || len(q.Get("state")) > 100 || q.Get("state") == "" ||
		len(q["code"]) != 1 || len(q.Get("code")) > 4096 || q.Get("code") == "" {
		sendError(w, problem(401, "invalid_login"), r.Pattern)
		return
	}
	http.SetCookie(w, challengeCookie("", -1))
	nonce, err := s.consumeChallenge(r.Context(), q.Get("state"), browser.Value)
	if err != nil {
		sendError(w, err, r.Pattern)
		return
	}
	login := s.site.Login
	token, err := login.identity(r.Context(), q.Get("code"), browser.Value, nonce)
	if err != nil {
		sendError(w, err, r.Pattern)
		return
	}
	if err := s.startSession(w, r, login.issuer, token.Subject, token.Expiry); err != nil {
		sendError(w, err, r.Pattern)
		return
	}
	http.Redirect(w, r, "/staff", http.StatusSeeOther)
}

// The facility shell uses the same active-staff and recovery checks as the API.
// A stale cookie sends the browser through the facility identity provider again.
func (s *server) facilityPageAllowed(w http.ResponseWriter, r *http.Request) bool {
	c, err := r.Cookie(s.sessionCookie().Name)
	if err == nil {
		tx, err := beginFacility(r.Context(), s.db, s.site.FacilityID)
		if err != nil {
			sendError(w, err, r.Pattern)
			return false
		}
		_, err = s.actor(r.Context(), tx, c.Value, r)
		tx.Rollback()
		if err == nil {
			return true
		}
		var refused requestError
		if !errors.As(err, &refused) || refused.status != http.StatusUnauthorized {
			sendError(w, err, r.Pattern)
			return false
		}
	}
	http.Redirect(w, r, facilitySignInPath, http.StatusSeeOther)
	return false
}

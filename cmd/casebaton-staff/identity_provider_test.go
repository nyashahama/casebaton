//go:build staffui

package main

import (
	"crypto"
	"crypto/rand"
	"crypto/rsa"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"math/big"
	"net/http"
	"net/http/httptest"
	"net/url"
	"sync"
	"testing"
	"time"
)

type providerCode struct{ nonce, challenge, redirect string }

type testIssuer struct {
	*httptest.Server
	key          *rsa.PrivateKey
	clientSecret string
	mu           sync.Mutex
	codes        map[string]providerCode
	subject, acr string
}

func newTestIssuer(t *testing.T) *testIssuer {
	t.Helper()
	key, err := rsa.GenerateKey(rand.Reader, 2048)
	if err != nil {
		t.Fatal(err)
	}
	p := &testIssuer{key: key, clientSecret: rand.Text(), codes: map[string]providerCode{}, subject: "clerk", acr: "facility-mfa"}
	p.Server = httptest.NewTLSServer(http.HandlerFunc(p.serve))
	t.Cleanup(p.Close)
	return p
}

func (p *testIssuer) claimIdentity(sub, acr string) {
	p.mu.Lock()
	defer p.mu.Unlock()
	p.subject, p.acr = sub, acr
}

func (p *testIssuer) serve(w http.ResponseWriter, r *http.Request) {
	encode := base64.RawURLEncoding.EncodeToString
	w.Header().Set("Content-Type", "application/json")
	switch r.URL.Path {
	case "/.well-known/openid-configuration":
		json.NewEncoder(w).Encode(map[string]any{"issuer": p.URL, "authorization_endpoint": p.URL + "/authorize", "token_endpoint": p.URL + "/token", "jwks_uri": p.URL + "/keys", "id_token_signing_alg_values_supported": []string{"RS256"}})
	case "/keys":
		json.NewEncoder(w).Encode(map[string]any{"keys": []map[string]string{{"kid": "test", "alg": "RS256", "use": "sig", "kty": "RSA", "n": encode(p.key.N.Bytes()), "e": encode(big.NewInt(int64(p.key.E)).Bytes())}}})
	case "/authorize":
		q := r.URL.Query()
		if q.Get("client_id") != "facility-test" || q.Get("code_challenge_method") != "S256" || q.Get("acr_values") != "facility-mfa" ||
			q.Get("state") == "" || q.Get("nonce") == "" || q.Get("code_challenge") == "" {
			http.Error(w, "invalid request", 400)
			return
		}
		code := rand.Text()
		p.mu.Lock()
		p.codes[code] = providerCode{q.Get("nonce"), q.Get("code_challenge"), q.Get("redirect_uri")}
		p.mu.Unlock()
		http.Redirect(w, r, q.Get("redirect_uri")+"?"+url.Values{"code": {code}, "state": {q.Get("state")}}.Encode(), 303)
	case "/token":
		client, secret, ok := r.BasicAuth()
		if !ok || client != "facility-test" || secret != p.clientSecret {
			http.Error(w, "client required", 401)
			return
		}
		code := r.FormValue("code")
		p.mu.Lock()
		entry, found := p.codes[code]
		delete(p.codes, code)
		subject, acr := p.subject, p.acr
		p.mu.Unlock()
		verifier := sha256.Sum256([]byte(r.FormValue("code_verifier")))
		if !found || encode(verifier[:]) != entry.challenge || r.FormValue("redirect_uri") != entry.redirect {
			http.Error(w, "invalid code", 400)
			return
		}
		now := time.Now()
		claims, _ := json.Marshal(map[string]any{"iss": p.URL, "sub": subject, "aud": "facility-test", "nonce": entry.nonce, "acr": acr, "iat": now.Unix(), "exp": now.Add(time.Hour).Unix()})
		body := encode([]byte(`{"alg":"RS256","kid":"test"}`)) + "." + encode(claims)
		digest := sha256.Sum256([]byte(body))
		signature, err := rsa.SignPKCS1v15(rand.Reader, p.key, crypto.SHA256, digest[:])
		if err != nil {
			http.Error(w, "signing failed", 500)
			return
		}
		json.NewEncoder(w).Encode(map[string]string{"id_token": body + "." + encode(signature), "access_token": rand.Text(), "token_type": "Bearer"})
	default:
		http.NotFound(w, r)
	}
}

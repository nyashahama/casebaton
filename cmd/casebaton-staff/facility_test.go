//go:build staffui

package main

import (
	"bufio"
	"bytes"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"encoding/pem"
	"io"
	"net/http"
	"net/http/cookiejar"
	"net/http/httptest"
	"net/http/httputil"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

// This database has the release schema and runtime grants, with no rehearsal fixtures.
func TestFacilityStartsOnProvisionedDatabase(t *testing.T) {
	if os.Getenv("CASEBATON_FACILITY_TEST") != "1" {
		t.Skip("requires a disposable empty facility database")
	}
	root, err := filepath.Abs("../..")
	if err != nil {
		t.Fatal(err)
	}
	provider := newTestIssuer(t)
	issuer := provider.URL
	dir := t.TempDir()
	var upstream atomic.Pointer[url.URL]
	proxy := httptest.NewTLSServer(&httputil.ReverseProxy{
		Rewrite: func(r *httputil.ProxyRequest) {
			r.SetURL(upstream.Load())
			r.Out.Host = r.In.Host
		},
		ModifyResponse: traceFacilityResponses(t),
	})
	defer proxy.Close()
	publicOrigin := proxy.URL
	// A separate browser site exercises the cross-site callback cookie policy.
	if os.Getenv("CASEBATON_FACILITY_BROWSER") != "" {
		publicOrigin = strings.Replace(proxy.URL, "127.0.0.1", "localhost", 1)
	}
	cert := provider.Certificate()
	ca := filepath.Join(dir, "identity-ca.pem")
	if err := os.WriteFile(ca, pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: cert.Raw}), 0600); err != nil {
		t.Fatal(err)
	}
	secret := filepath.Join(dir, "client-secret")
	if err := os.WriteFile(secret, []byte(provider.clientSecret), 0600); err != nil {
		t.Fatal(err)
	}
	profile, err := os.ReadFile(filepath.Join(root, "db/example_site.json"))
	if err != nil {
		t.Fatal(err)
	}
	profile = bytes.ReplaceAll(profile, []byte("https://identity.example"), []byte(issuer))
	provision := func(input []byte, want bool) {
		t.Helper()
		cmd := exec.CommandContext(t.Context(), filepath.Join(root, "bin/casebaton-migrate"), "provision", "-")
		cmd.Stdin = bytes.NewReader(input)
		out, err := cmd.CombinedOutput()
		if (err == nil) != want {
			t.Fatalf("provision: %v, %s", err, out)
		}
	}
	// A misspelled source owner must roll the entire attempt back.
	provision(bytes.Replace(profile, []byte(`"owner": "booker"`), []byte(`"owner": "missing"`), 1), false)
	provision(profile, true)
	provision(profile, true)
	provision(bytes.Replace(profile, []byte("signed-pilot-policy"), []byte("different-approval"), 1), false)
	journal := filepath.Join(dir, "journal")
	if err := os.Mkdir(journal, 0700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(journal, "generation"), []byte("1\n"), 0600); err != nil {
		t.Fatal(err)
	}
	var parsed struct {
		FacilityID string `json:"facilityId"`
	}
	if err := json.Unmarshal(profile, &parsed); err != nil {
		t.Fatal(err)
	}
	cmd := exec.CommandContext(t.Context(), filepath.Join(root, "bin/casebaton-staff"), "-facility", parsed.FacilityID, "-listen", "127.0.0.1:0", "-booking-journal", journal)
	cmd.Env = append(os.Environ(), "PGUSER=casebaton_app", "SSL_CERT_FILE="+ca, "CASEBATON_PUBLIC_ORIGIN="+publicOrigin, "CASEBATON_OIDC_ISSUER="+issuer,
		"CASEBATON_OIDC_CLIENT_ID=facility-test", "CASEBATON_OIDC_CLIENT_SECRET_FILE="+secret, "CASEBATON_OIDC_REQUIRED_ACR=facility-mfa")
	out, err := cmd.StdoutPipe()
	if err != nil {
		t.Fatal(err)
	}
	var stderr bytes.Buffer
	cmd.Stderr = &stderr
	if err := cmd.Start(); err != nil {
		t.Fatal(err)
	}
	defer func() { cmd.Process.Signal(os.Interrupt); cmd.Wait() }()
	line, err := bufio.NewReader(out).ReadString('\n')
	if err != nil || !strings.HasPrefix(line, "Facility staff service listening on ") {
		t.Fatalf("startup: %s %s", line, stderr.String())
	}
	listen := strings.TrimSpace(strings.TrimPrefix(line, "Facility staff service listening on "))
	backend, _ := url.Parse("http://" + listen)
	upstream.Store(backend)
	if chrome := os.Getenv("CASEBATON_FACILITY_BROWSER"); chrome != "" {
		keyDigest := sha256.Sum256(proxy.Certificate().RawSubjectPublicKeyInfo)
		browser := exec.CommandContext(t.Context(), "node", filepath.Join(root, "staffweb/test/facility-login.mjs"))
		browser.Dir = root
		browser.Env = append(os.Environ(), "STAFF_URL="+publicOrigin, "CHROME_BIN="+chrome, "TEST_CERT_SPKI="+base64.StdEncoding.EncodeToString(keyDigest[:]))
		out, err := browser.CombinedOutput()
		if err != nil {
			t.Fatalf("browser sign-in: %v %s", err, out)
		}
		t.Log(strings.TrimSpace(string(out)))
		return
	}
	client := proxy.Client()
	client.Timeout = 5 * time.Second
	client.CheckRedirect = func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }
	request := func(method, address, host string) (*http.Response, []byte) {
		t.Helper()
		q, err := http.NewRequest(method, address, nil)
		if err != nil {
			t.Fatal(err)
		}
		if host != "" {
			q.Host = host
		}
		res, err := client.Do(q)
		if err != nil {
			t.Fatal(err)
		}
		body, err := io.ReadAll(res.Body)
		res.Body.Close()
		if err != nil {
			t.Fatal(err)
		}
		return res, body
	}
	if r, _ := request("GET", proxy.URL+"/auth/login", "wrong.example"); r.StatusCode != 403 {
		t.Fatalf("unknown host: %d", r.StatusCode)
	}
	if r, _ := request("POST", proxy.URL+"/v1/login", ""); r.StatusCode != 404 {
		t.Fatalf("local password login: %d", r.StatusCode)
	}
	if r, body := request("GET", proxy.URL+"/v1/session", ""); r.StatusCode != 401 || !bytes.Contains(body, []byte(`"signInUrl":"/auth/login"`)) {
		t.Fatalf("signed-out facility session did not supply its sign-in route: %d %s", r.StatusCode, body)
	}
	signin := func() (*http.Response, string) {
		t.Helper()
		client.Jar, _ = cookiejar.New(nil)
		entry, _ := request("GET", proxy.URL+"/", "")
		if entry.StatusCode != 303 || entry.Header.Get("Location") != "/auth/login" {
			t.Fatalf("staff entry did not start sign-in: %d", entry.StatusCode)
		}
		start, _ := request("GET", proxy.URL+"/auth/login", "")
		cookies := start.Cookies()
		if start.StatusCode != 303 || len(cookies) != 1 || !cookies[0].HttpOnly || !cookies[0].Secure || cookies[0].SameSite != http.SameSiteLaxMode {
			t.Fatal("missing browser-bound login")
		}
		consent, _ := request("GET", start.Header.Get("Location"), "")
		callback := consent.Header.Get("Location")
		if !strings.HasPrefix(callback, publicOrigin+"/auth/callback?") {
			t.Fatalf("unexpected provider response %d", consent.StatusCode)
		}
		done, _ := request("GET", callback, "")
		return done, callback
	}
	signed, callback := signin()
	if signed.StatusCode != 303 || signed.Header.Get("Location") != "/" {
		t.Fatalf("valid callback returned %d", signed.StatusCode)
	}
	var secure bool
	for _, c := range signed.Cookies() {
		if c.Name == "__Host-casebaton_staff" {
			secure = c.Secure && c.HttpOnly && c.Path == "/"
		}
	}
	if !secure {
		t.Fatal("missing private facility session cookie")
	}
	if r, body := request("GET", proxy.URL+"/v1/session", ""); r.StatusCode != 200 || !bytes.Contains(body, []byte(`"facilityId":"PILOT"`)) || !bytes.Contains(body, []byte(`"signInUrl":"/auth/login"`)) {
		t.Fatalf("staff session: %d %s", r.StatusCode, body)
	}
	if r, body := request("GET", proxy.URL+"/v1/facilities/PILOT/sources", ""); r.StatusCode != 200 || !bytes.Contains(body, []byte(`"sourceRef":"theatre"`)) {
		t.Fatalf("provisioned clerk/source: %d %s", r.StatusCode, body)
	}
	verifyFacilityIntake(t, client, proxy.URL)
	if r, _ := request("GET", callback, ""); r.StatusCode != 303 || r.Header.Get("Location") != "/?signin=expired" {
		t.Fatalf("repeated callback: %d %s", r.StatusCode, r.Header.Get("Location"))
	}
	for _, tc := range []struct{ subject, acr, reason string }{
		{"clerk", "password-only", "mfa_required"}, {"unprovisioned", "facility-mfa", "not_registered"}} {
		provider.claimIdentity(tc.subject, tc.acr)
		r, _ := signin()
		if r.StatusCode != 303 || r.Header.Get("Location") != "/?signin="+tc.reason {
			t.Fatalf("unapproved identity/assurance: %d %s", r.StatusCode, r.Header.Get("Location"))
		}
		for _, c := range r.Cookies() {
			if c.Name == "__Host-casebaton_staff" && c.MaxAge >= 0 {
				t.Fatal("a refused sign-in set a session cookie")
			}
		}
		// The page explaining the refusal is served, not another trip to the provider.
		if page, _ := request("GET", proxy.URL+"/?signin="+tc.reason, ""); page.StatusCode != 200 {
			t.Fatalf("refusal page: %d", page.StatusCode)
		}
	}
	if page, _ := request("GET", proxy.URL+"/?signin=anything", ""); page.StatusCode != 303 {
		t.Fatalf("an unknown reason must start sign-in: %d", page.StatusCode)
	}
}

// Capture only synthetic API responses. The registered method and path template
// come from the same inventory the checker compares with the published contract.
func traceFacilityResponses(t *testing.T) func(*http.Response) error {
	t.Helper()
	path := os.Getenv("CASEBATON_FACILITY_HTTP_ROUTE_LOG")
	if path == "" {
		return nil
	}
	var patterns []string
	if err := json.Unmarshal([]byte(os.Getenv("CASEBATON_FACILITY_HTTP_ROUTES")), &patterns); err != nil {
		t.Fatalf("read facility API route inventory: %v", err)
	}
	if len(patterns) == 0 {
		t.Fatal("facility API route inventory is empty")
	}
	mux := http.NewServeMux()
	for _, pattern := range patterns {
		mux.HandleFunc(pattern, http.NotFound)
	}
	trace, err := os.OpenFile(path, os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0600)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { trace.Close() })
	return func(response *http.Response) error {
		_, pattern := mux.Handler(response.Request)
		if pattern == "" {
			return nil
		}
		body, err := io.ReadAll(response.Body)
		response.Body.Close()
		if err != nil {
			return err
		}
		response.Body = io.NopCloser(bytes.NewReader(body))
		return json.NewEncoder(trace).Encode(struct {
			Pattern     string `json:"pattern"`
			Status      int    `json:"status"`
			ContentType string `json:"contentType"`
			Body        string `json:"body"`
		}{pattern, response.StatusCode, response.Header.Get("Content-Type"), string(body)})
	}
}

// A new operator obtains every case-specific and resource key through their own
// signed-in API. The provisioned database has no people, bookings or sessions.
func verifyFacilityIntake(t *testing.T, client *http.Client, origin string) {
	t.Helper()
	var csrf string
	call := func(method, path, key string, body map[string]any, want int) map[string]any {
		t.Helper()
		var payload bytes.Buffer
		if body != nil {
			if err := json.NewEncoder(&payload).Encode(body); err != nil {
				t.Fatal(err)
			}
		}
		req, err := http.NewRequest(method, origin+path, &payload)
		if err != nil {
			t.Fatal(err)
		}
		if body != nil {
			req.Header.Set("Content-Type", "application/json")
			req.Header.Set("Idempotency-Key", key)
			req.Header.Set("X-CSRF-Token", csrf)
		}
		res, err := client.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		defer res.Body.Close()
		var result map[string]any
		if err := json.NewDecoder(res.Body).Decode(&result); err != nil {
			t.Fatal(err)
		}
		if res.StatusCode != want {
			t.Fatalf("%s %s: %d %v", method, path, res.StatusCode, result)
		}
		return result
	}
	prefix := "/v1/facilities/PILOT"
	sess := call("GET", "/v1/session", "", nil, 200)
	csrf = sess["csrfToken"].(string)
	if result := call("GET", prefix+"/worklist", "", nil, 200); result["sourceStatus"] != "no_session" {
		t.Fatalf("unexpected initial list: %v", result)
	}
	src := call("GET", prefix+"/sources", "", nil, 200)["items"].([]any)[0].(map[string]any)
	path := prefix + "/sources/" + src["sourceId"].(string)
	opts := call("GET", path+"/intake-options", "", nil, 200)
	practice := opts["practices"].([]any)[0].(map[string]any)
	clinician := practice["clinicalOwners"].([]any)[0].(map[string]any)
	liaison := practice["fundingLiaisons"].([]any)[0].(map[string]any)
	now := time.Now().UTC().Truncate(time.Microsecond)
	session := call("POST", path+"/sessions", "register-test-session", map[string]any{
		"epochId": opts["activeEpochId"], "sessionRef": "PILOT-LIST", "roomRef": opts["roomRefs"].([]any)[0],
		"surgeonRef": opts["surgeonRefs"].([]any)[0], "startsAt": now.Add(time.Hour), "endsAt": now.Add(2 * time.Hour), "reference": "signed-room-roster", "observedAt": now,
	}, 201)
	if view := call("GET", "/v1/session", "", nil, 200); view["sessionId"] != "PILOT-LIST" || view["sessionUuid"] != session["sessionId"] {
		t.Fatalf("default session: %v (%v)", view["sessionId"], view["sessionUuid"])
	}
	patient := call("POST", path+"/cases", "register-test-case", map[string]any{
		"epochId": opts["activeEpochId"], "patientIssuer": "H1", "patientId": "new-person", "caseRef": "new-case", "practiceId": practice["practiceId"],
		"clinicalOwnerId": clinician["staffId"], "fundingLiaisonId": liaison["staffId"], "procedureCode": "CATARACT", "side": "left",
		"priority": "routine", "waitingSince": now.Add(-24 * time.Hour), "waitingListRef": "pilot-entry", "reference": "reviewed-list-entry", "observedAt": now,
	}, 201)
	if patient["personId"] == nil || patient["caseId"] == nil {
		t.Fatal("verified intake did not register a patient and case")
	}
}

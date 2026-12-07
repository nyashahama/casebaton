package staff

import (
	"bytes"
	"crypto/rand"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"slices"
	"strings"
	"testing"
	"testing/fstest"
)

func TestStaffAPIRouteInventory(t *testing.T) {
	path := os.Getenv("CASEBATON_HTTP_ROUTE_INVENTORY")
	if path == "" {
		t.Skip("the OpenAPI checker requests the staff route inventory")
	}
	routes := make(map[string]bool)
	for _, site := range []Site{{}, {Login: &FacilityLogin{}}} {
		s := Handler(nil, site, fstest.MapFS{}).(*server)
		for _, pattern := range s.mux.patterns {
			_, destination, hasMethod := strings.Cut(pattern, " ")
			if !hasMethod {
				destination = pattern
			}
			slash := strings.IndexByte(destination, '/')
			if slash < 0 || !staffAPIPath(destination[slash:]) {
				continue
			}
			if !hasMethod {
				if pattern != "/v1" && pattern != "/v1/" {
					t.Errorf("unqualified staff API registration: %s", pattern)
				}
				continue
			}
			routes[pattern] = true
		}
	}
	patterns := make([]string, 0, len(routes))
	for pattern := range routes {
		patterns = append(patterns, pattern)
	}
	slices.Sort(patterns)
	data, err := json.Marshal(patterns)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, data, 0600); err != nil {
		t.Fatal(err)
	}
}

func staffAPIPath(path string) bool {
	return path == "/v1" || strings.HasPrefix(path, "/v1/")
}

type contractExchange struct {
	Pattern     string `json:"pattern"`
	Status      int    `json:"status"`
	ContentType string `json:"contentType"`
	Body        string `json:"body"`
}

func testStaffAccounts(subjects ...string) map[string]string {
	accounts := make(map[string]string, len(subjects))
	for _, subject := range subjects {
		accounts[subject] = rand.Text()
	}
	return accounts
}

func signInTestStaff(t *testing.T, send func(*http.Request) *httptest.ResponseRecorder, subject, password string) *http.Cookie {
	t.Helper()
	body, err := json.Marshal(map[string]string{"username": subject, "password": password})
	if err != nil {
		t.Fatal(err)
	}
	req := httptest.NewRequest(http.MethodPost, "http://localhost/v1/login", bytes.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	out := send(req)
	cookies := out.Result().Cookies()
	if out.Code != http.StatusOK || len(cookies) != 1 {
		t.Fatalf("sign in as %s: HTTP %d, %d cookies", subject, out.Code, len(cookies))
	}
	return cookies[0]
}

// Use real loopback HTTP for the contract run. The ordinary suite still uses in-process requests.
func staffHTTPTestClient(t *testing.T, handler http.Handler) func(*http.Request) *httptest.ResponseRecorder {
	t.Helper()
	path := os.Getenv("CASEBATON_HTTP_ROUTE_LOG")
	if path == "" {
		return func(req *http.Request) *httptest.ResponseRecorder {
			out := httptest.NewRecorder()
			handler.ServeHTTP(out, req)
			return out
		}
	}
	trace, err := os.OpenFile(path, os.O_CREATE|os.O_WRONLY|os.O_APPEND, 0600)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { trace.Close() })
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		out := httptest.NewRecorder()
		handler.ServeHTTP(out, r)
		pattern := r.Pattern
		if s, ok := handler.(*server); ok && pattern == "" && staffAPIPath(r.URL.Path) {
			// A host or origin refusal happens before ServeMux records the match.
			_, pattern = s.mux.Handler(r)
		}
		if _, destination, found := strings.Cut(pattern, " "); found && staffAPIPath(destination) {
			// The harness uses synthetic accounts and owns this disposable, private trace.
			// Exclude requests, cookies, and the actual URL.
			exchange := contractExchange{Pattern: pattern, Status: out.Code, ContentType: out.Header().Get("Content-Type"), Body: out.Body.String()}
			if err := json.NewEncoder(trace).Encode(exchange); err != nil {
				t.Errorf("record exchange for %s: %v", pattern, err)
			}
			checkStaffResponse(t, pattern, out)
		}
		for key, values := range out.Header() {
			w.Header()[key] = values
		}
		w.WriteHeader(out.Code)
		_, _ = w.Write(out.Body.Bytes())
	}))
	t.Cleanup(srv.Close)
	base, err := url.Parse(srv.URL)
	if err != nil {
		t.Fatal(err)
	}
	client := srv.Client()
	return func(req *http.Request) *httptest.ResponseRecorder {
		t.Helper()
		req = req.Clone(t.Context())
		req.URL.Scheme, req.URL.Host = base.Scheme, base.Host
		req.RequestURI = ""
		response, err := client.Do(req)
		if err != nil {
			t.Error("staff HTTP request failed:", err)
			return httptest.NewRecorder()
		}
		defer response.Body.Close()
		out := httptest.NewRecorder()
		for key, values := range response.Header {
			out.Header()[key] = values
		}
		out.WriteHeader(response.StatusCode)
		if _, err := io.Copy(out, response.Body); err != nil {
			t.Error("staff HTTP response failed:", err)
		}
		return out
	}
}

func checkStaffResponse(t *testing.T, route string, response *httptest.ResponseRecorder) {
	t.Helper()
	if response.Header().Get("Cache-Control") != "no-store" {
		t.Errorf("%s %d can be cached", route, response.Code)
	}
	if response.Code == http.StatusNoContent {
		if response.Body.Len() != 0 {
			t.Errorf("%s 204 contained a body", route)
		}
		return
	}
	if response.Code >= 500 {
		t.Errorf("%s returned unexpected server error %d", route, response.Code)
	}
	if !strings.HasPrefix(response.Header().Get("Content-Type"), "application/json") || !json.Valid(response.Body.Bytes()) {
		t.Errorf("%s %d did not return JSON", route, response.Code)
		return
	}
	if response.Code >= 400 {
		var problem struct {
			Code string `json:"code"`
		}
		if json.Unmarshal(response.Body.Bytes(), &problem) != nil || problem.Code == "" {
			t.Errorf("%s %d did not return an error code", route, response.Code)
		}
	}
}

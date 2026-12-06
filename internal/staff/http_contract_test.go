package staff

import (
	"bytes"
	"crypto/rand"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"strings"
	"testing"
)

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
		if strings.Contains(r.Pattern, " /v1/") {
			// Only log the matched route template and status. Never log a body, cookie, or record ID.
			if _, err := fmt.Fprintf(trace, "%s\t%d\n", r.Pattern, out.Code); err != nil {
				t.Errorf("record status for %s: %v", r.Pattern, err)
			}
			checkStaffResponse(t, r.Pattern, out)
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

package staff

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"testing/fstest"
)

// Signed-out requests must be rejected before any tenant data is read.
func TestSignedOutAndUnknownRoutes(t *testing.T) {
	site := Site{FacilityID: "00000000-0000-4000-8000-000000000001", FacilityCode: "F1", SessionRef: "S11"}
	api := newServer(nil, site, fstest.MapFS{"index.html": {Data: []byte("Staff app")}})
	for _, test := range []struct {
		path   string
		Status int    `json:"-"`
		Body   string `json:"-"`
	}{
		{"/v1/session", 401, "sign_in_required"}, {"/v1/missing", 404, "not_found"},
		{"/assets/gone.js", 404, ""}, {"/staff/cases/example", 200, "Staff app"},
	} {
		req := httptest.NewRequest("GET", "http://127.0.0.1"+test.path, nil)
		out := httptest.NewRecorder()
		api.ServeHTTP(out, req)
		if out.Code != test.Status || !strings.Contains(out.Body.String(), test.Body) {
			t.Errorf("%s returned %d %q", test.path, out.Code, out.Body.String())
		}
		if strings.HasPrefix(test.path, "/v1/") && out.Header().Get("Cache-Control") != "no-store" {
			t.Error("staff response could be cached")
		}
	}
}

// Local credentials must only be accepted from a browser on this same origin.
func TestLocalLoginBoundary(t *testing.T) {
	site := Site{Accounts: map[string]string{"clerk": "only-for-this-test"}}
	server := newServer(nil, site, fstest.MapFS{})
	for _, test := range []struct {
		host, origin, password string
		want                   int
	}{
		{"127.0.0.1", "https://wrong.example", "only-for-this-test", 403},
		{"staff.example", "http://staff.example", "only-for-this-test", 403},
		{"127.0.0.1", "http://127.0.0.1", "wrong", 401},
	} {
		body, _ := json.Marshal(map[string]string{"username": "clerk", "password": test.password})
		req := httptest.NewRequest(http.MethodPost, "http://"+test.host+"/v1/login", bytes.NewReader(body))
		req.Header.Set("Origin", test.origin)
		req.Header.Set("Content-Type", "application/json")
		out := httptest.NewRecorder()
		server.ServeHTTP(out, req)
		if out.Code != test.want || len(out.Result().Cookies()) > 0 {
			t.Errorf("%s -> %s returned %d", test.origin, test.host, out.Code)
		}
	}
}

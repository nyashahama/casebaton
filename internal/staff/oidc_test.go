package staff

import (
	"net/http/httptest"
	"testing"
	"testing/fstest"
)

// Identity routes must never fall through to the rehearsal frontend.
func TestRehearsalHasNoFederatedSignIn(t *testing.T) {
	h := Handler(nil, LocalSite{}, fstest.MapFS{"index.html": {Data: []byte("staff")}})
	for _, path := range []string{"/auth/login", "/auth/callback"} {
		w := httptest.NewRecorder()
		h.ServeHTTP(w, httptest.NewRequest("GET", "http://127.0.0.1"+path, nil))
		if w.Code != 404 {
			t.Errorf("%s returned %d, want unavailable", path, w.Code)
		}
	}
}

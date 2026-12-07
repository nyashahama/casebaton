package staff

import "net/http"

// Keep the exact registration patterns so the contract test can compare the running
// router in both sign-in modes with the published API.
type routeMux struct {
	http.ServeMux
	patterns []string
}

func (m *routeMux) Handle(pattern string, handler http.Handler) {
	m.ServeMux.Handle(pattern, handler)
	m.patterns = append(m.patterns, pattern)
}

func (m *routeMux) HandleFunc(pattern string, handler func(http.ResponseWriter, *http.Request)) {
	m.Handle(pattern, http.HandlerFunc(handler))
}

package staff

import (
	"go/parser"
	"go/token"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"testing"
)

// allowedImports is the dependency direction between the staff packages. Each package may
// import only the packages listed for it; the staff package itself wires them all together.
// docs/design/05-architecture.md describes the boundaries. Change this map only with that page.
var allowedImports = map[string][]string{
	"core":     {},
	"outbox":   {"core"},
	"admin":    {"core", "outbox"},
	"sources":  {"core"},
	"cases":    {"core"},
	"offers":   {"core", "cases"},
	"outcomes": {"core", "offers", "sources"},
}

func TestPackageBoundaries(t *testing.T) {
	const prefix = "github.com/nyashahama/casebaton/internal/staff/"
	entries, err := os.ReadDir(".")
	if err != nil {
		t.Fatal(err)
	}
	for _, e := range entries {
		if !e.IsDir() {
			continue
		}
		pkg := e.Name()
		allowed, known := allowedImports[pkg]
		if !known {
			t.Errorf("internal/staff/%s is not in allowedImports; add it with the packages it may use", pkg)
			continue
		}
		files, _ := filepath.Glob(filepath.Join(pkg, "*.go"))
		seen := map[string]bool{}
		for _, file := range files {
			if strings.HasSuffix(file, "_test.go") {
				continue
			}
			f, err := parser.ParseFile(token.NewFileSet(), file, nil, parser.ImportsOnly)
			if err != nil {
				t.Fatal(err)
			}
			for _, spec := range f.Imports {
				path, _ := strconv.Unquote(spec.Path.Value)
				if path == strings.TrimSuffix(prefix, "/") {
					t.Errorf("%s imports the staff package, which wires the workflows and must not be imported by them", file)
				}
				if dep, ok := strings.CutPrefix(path, prefix); ok && !seen[dep] {
					seen[dep] = true
					if !contains(allowed, dep) {
						t.Errorf("%s imports %s; %s may import only %v", file, dep, pkg, allowed)
					}
				}
			}
		}
	}
	// Keep the map free of packages that no longer exist.
	names := make([]string, 0, len(allowedImports))
	for pkg := range allowedImports {
		names = append(names, pkg)
	}
	sort.Strings(names)
	for _, pkg := range names {
		if _, err := os.Stat(pkg); err != nil {
			t.Errorf("allowedImports lists %s, which does not exist", pkg)
		}
	}
}

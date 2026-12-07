package staff

import (
	"context"
	"fmt"
	"go/ast"
	"go/parser"
	"go/token"
	"io/fs"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5"
)

// dynamicQueries lists the call sites whose SQL is assembled at run time, so the static check
// below cannot read it. Each entry is "file:function" and says why. Prefer a constant query:
// a new entry needs a reason a reviewer accepts.
var dynamicQueries = map[string]string{}

// staffQuery is one SQL statement found in the staff packages, with the number of values the
// code scans from each row, or -1 when the code does not scan it in a way the check can count.
type staffQuery struct {
	at    string
	sql   string
	scans int
}

// TestQueriesMatchSchema sends every SQL statement in the staff packages to PostgreSQL to be
// parsed and planned against the migrated schema, the same step the driver takes before it
// runs a query. A renamed column, a dropped table, a type mismatch or a Scan with the wrong
// number of destinations fails here, with the file and line, instead of in a workflow.
//
// check_staff.py runs it against a migrated database as the service role.
func TestQueriesMatchSchema(t *testing.T) {
	queries, dynamic := staffQueries(t)
	for _, site := range dynamic {
		if _, ok := dynamicQueries[site]; !ok {
			t.Errorf("%s builds its SQL at run time; use a constant or add it to dynamicQueries with a reason", site)
		}
	}
	for site := range dynamicQueries {
		if !contains(dynamic, site) {
			t.Errorf("dynamicQueries lists %s, which no longer builds SQL at run time", site)
		}
	}
	// The extractor must keep finding the queries; a parser change that finds none would pass.
	if len(queries) < 250 {
		t.Fatalf("found only %d queries; the extractor has stopped recognising query calls", len(queries))
	}

	dsn := os.Getenv("CASEBATON_QUERY_TEST_DSN")
	if dsn == "" {
		t.Skip("run with CASEBATON_QUERY_TEST_DSN set to a migrated database; make test does this")
	}
	ctx := context.Background()
	conn, err := pgx.Connect(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close(ctx)
	if _, err := conn.Exec(ctx, "SELECT set_config('search_path','casebaton,public',false)"); err != nil {
		t.Fatal(err)
	}
	for i, q := range queries {
		name := fmt.Sprintf("schema_check_%d", i)
		desc, err := conn.Prepare(ctx, name, q.sql)
		if err != nil {
			t.Errorf("%s: %v", q.at, err)
			continue
		}
		if q.scans >= 0 && q.scans != len(desc.Fields) {
			t.Errorf("%s: the query returns %d columns but the code scans %d", q.at, len(desc.Fields), q.scans)
		}
		if err := conn.Deallocate(ctx, name); err != nil {
			t.Fatal(err)
		}
	}
	scanned := 0
	for _, q := range queries {
		if q.scans >= 0 {
			scanned++
		}
	}
	t.Logf("prepared %d queries and checked the scan width of %d", len(queries), scanned)
}

func contains(list []string, s string) bool {
	for _, v := range list {
		if v == s {
			return true
		}
	}
	return false
}

// queryMethods maps each database/sql method that takes SQL to the position of its SQL argument.
var queryMethods = map[string]int{
	"QueryContext": 1, "QueryRowContext": 1, "ExecContext": 1, "PrepareContext": 1,
	"Query": 0, "QueryRow": 0, "Exec": 0, "Prepare": 0,
}

// staffQueries reads the non-test Go files under internal/staff and returns every query whose
// text is a constant expression, and the call sites whose text is not.
func staffQueries(t *testing.T) ([]staffQuery, []string) {
	t.Helper()
	x := &extractor{fset: token.NewFileSet(), consts: map[string]ast.Expr{}, funcs: map[string]*ast.FuncDecl{}, wrappers: map[string]int{}}
	var all []*ast.FuncDecl
	dirOf := map[*ast.FuncDecl]string{}
	err := filepath.WalkDir(".", func(path string, d fs.DirEntry, err error) error {
		if err != nil || d.IsDir() || !strings.HasSuffix(path, ".go") || strings.HasSuffix(path, "_test.go") {
			return err
		}
		f, err := parser.ParseFile(x.fset, path, nil, 0)
		if err != nil {
			return err
		}
		pkg := packageOf(path)
		for _, d := range f.Decls {
			switch d := d.(type) {
			case *ast.GenDecl:
				if d.Tok != token.CONST {
					continue
				}
				for _, s := range d.Specs {
					v := s.(*ast.ValueSpec)
					for i, n := range v.Names {
						if i < len(v.Values) {
							x.consts[pkg+"."+n.Name] = v.Values[i]
						}
					}
				}
			case *ast.FuncDecl:
				if d.Body == nil {
					continue
				}
				if d.Recv == nil {
					x.funcs[pkg+"."+d.Name.Name] = d
				}
				all = append(all, d)
				dirOf[d] = pkg
			}
		}
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
	// A function that passes one of its parameters to a query method is a query wrapper: its
	// callers supply the SQL, so check it at each call.
	for _, fn := range all {
		params := paramIndex(fn)
		ast.Inspect(fn.Body, func(n ast.Node) bool {
			if call, ok := n.(*ast.CallExpr); ok && isQueryCall(call) {
				if id, ok := call.Args[queryMethods[call.Fun.(*ast.SelectorExpr).Sel.Name]].(*ast.Ident); ok {
					if i, ok := params[id.Name]; ok && fn.Recv == nil {
						x.wrappers[dirOf[fn]+"."+fn.Name.Name] = i
					}
				}
			}
			return true
		})
	}
	sort.Slice(all, func(i, j int) bool {
		return x.fset.Position(all[i].Pos()).String() < x.fset.Position(all[j].Pos()).String()
	})
	var queries []staffQuery
	var dynamic []string
	for _, fn := range all {
		q, d := x.function(dirOf[fn], fn)
		queries = append(queries, q...)
		dynamic = append(dynamic, d...)
	}
	return queries, dynamic
}

// packageOf names the staff package a file belongs to: "staff" for the root, else its folder.
func packageOf(path string) string {
	if dir := filepath.Dir(path); dir != "." {
		return filepath.Base(dir)
	}
	return "staff"
}

func paramIndex(fn *ast.FuncDecl) map[string]int {
	params := map[string]int{}
	i := 0
	for _, field := range fn.Type.Params.List {
		if len(field.Names) == 0 {
			i++
		}
		for _, n := range field.Names {
			params[n.Name] = i
			i++
		}
	}
	return params
}

type extractor struct {
	fset     *token.FileSet
	consts   map[string]ast.Expr      // "pkg.Name" -> constant expression
	funcs    map[string]*ast.FuncDecl // "pkg.Name" -> function, for SQL fragment helpers
	wrappers map[string]int           // "pkg.Name" -> index of the SQL parameter
}

// scope is what an expression can refer to: the package it is in and the local values known.
type scope struct {
	pkg    string
	locals map[string]ast.Expr
	env    map[string]string // bound parameters of a fragment helper
	outer  *scope
}

// eval reads a string expression built from literals, constants, single-assignment locals and
// calls to helpers that return one such expression, such as core.DisplayNameSQL("s").
func (x *extractor) eval(e ast.Expr, s *scope, depth int) (string, bool) {
	if depth > 30 {
		return "", false
	}
	switch e := e.(type) {
	case *ast.BasicLit:
		if e.Kind != token.STRING {
			return "", false
		}
		v, err := strconv.Unquote(e.Value)
		return v, err == nil
	case *ast.ParenExpr:
		return x.eval(e.X, s, depth+1)
	case *ast.BinaryExpr:
		if e.Op != token.ADD {
			return "", false
		}
		a, ok1 := x.eval(e.X, s, depth+1)
		b, ok2 := x.eval(e.Y, s, depth+1)
		return a + b, ok1 && ok2
	case *ast.Ident:
		if v, ok := s.env[e.Name]; ok {
			return v, true
		}
		if v, ok := s.locals[e.Name]; ok {
			if v == nil {
				return "", false
			}
			return x.eval(v, s, depth+1)
		}
		if v, ok := x.consts[s.pkg+"."+e.Name]; ok {
			return x.eval(v, &scope{pkg: s.pkg}, depth+1)
		}
	case *ast.SelectorExpr:
		if pkg, ok := e.X.(*ast.Ident); ok {
			if v, ok := x.consts[pkg.Name+"."+e.Sel.Name]; ok {
				return x.eval(v, &scope{pkg: pkg.Name}, depth+1)
			}
		}
	case *ast.CallExpr:
		pkg, fn := x.callee(e, s.pkg)
		if fn == nil || len(fn.Body.List) != 1 {
			return "", false
		}
		ret, ok := fn.Body.List[0].(*ast.ReturnStmt)
		if !ok || len(ret.Results) != 1 {
			return "", false
		}
		env := map[string]string{}
		for name, i := range paramIndex(fn) {
			if i >= len(e.Args) {
				return "", false
			}
			v, ok := x.eval(e.Args[i], s, depth+1)
			if !ok {
				return "", false
			}
			env[name] = v
		}
		return x.eval(ret.Results[0], &scope{pkg: pkg, env: env}, depth+1)
	}
	return "", false
}

// callee finds the staff function a call names, as name(...) or pkg.Name(...).
func (x *extractor) callee(call *ast.CallExpr, pkg string) (string, *ast.FuncDecl) {
	switch f := call.Fun.(type) {
	case *ast.Ident:
		return pkg, x.funcs[pkg+"."+f.Name]
	case *ast.SelectorExpr:
		if id, ok := f.X.(*ast.Ident); ok {
			return id.Name, x.funcs[id.Name+"."+f.Sel.Name]
		}
	}
	return "", nil
}

// function finds the queries in one function. A local query variable is read when it is
// assigned once; each later "query += constant" adds a variant, such as a FOR UPDATE suffix.
func (x *extractor) function(pkg string, fn *ast.FuncDecl) ([]staffQuery, []string) {
	locals := map[string]ast.Expr{}
	appended := map[string][]ast.Expr{}
	params := paramIndex(fn)
	set := func(name string, value ast.Expr) {
		if _, seen := locals[name]; seen {
			locals[name] = nil // assigned twice: unknown
		} else {
			locals[name] = value
		}
	}
	for name := range params {
		locals[name] = nil
	}
	ast.Inspect(fn.Body, func(n ast.Node) bool {
		switch n := n.(type) {
		case *ast.AssignStmt:
			for i, lhs := range n.Lhs {
				id, ok := lhs.(*ast.Ident)
				if !ok {
					continue
				}
				switch {
				case n.Tok == token.ADD_ASSIGN && len(n.Rhs) == 1:
					appended[id.Name] = append(appended[id.Name], n.Rhs[0])
				case len(n.Rhs) == len(n.Lhs):
					set(id.Name, n.Rhs[i])
				default:
					set(id.Name, nil)
				}
			}
		case *ast.ValueSpec:
			for i, id := range n.Names {
				if i < len(n.Values) {
					set(id.Name, n.Values[i])
				} else {
					set(id.Name, nil)
				}
			}
		}
		return true
	})
	sc := &scope{pkg: pkg, locals: locals}

	// Count the destinations of Scan on a QueryRowContext result, or on rows from one query.
	scans := map[*ast.CallExpr]int{}
	rowsOf := map[string]*ast.CallExpr{}
	ast.Inspect(fn.Body, func(n ast.Node) bool {
		if as, ok := n.(*ast.AssignStmt); ok && len(as.Rhs) == 1 {
			if call, ok := as.Rhs[0].(*ast.CallExpr); ok && isQueryCall(call) {
				if id, ok := as.Lhs[0].(*ast.Ident); ok {
					if _, seen := rowsOf[id.Name]; seen {
						rowsOf[id.Name] = nil // reused for two queries: do not guess
					} else {
						rowsOf[id.Name] = call
					}
				}
			}
		}
		return true
	})
	ast.Inspect(fn.Body, func(n ast.Node) bool {
		call, ok := n.(*ast.CallExpr)
		if !ok {
			return true
		}
		sel, ok := call.Fun.(*ast.SelectorExpr)
		if !ok || sel.Sel.Name != "Scan" || call.Ellipsis.IsValid() {
			return true
		}
		var q *ast.CallExpr
		switch v := sel.X.(type) {
		case *ast.CallExpr:
			if isQueryCall(v) {
				q = v
			}
		case *ast.Ident:
			q = rowsOf[v.Name]
		}
		if q != nil {
			if prev, ok := scans[q]; ok && prev != len(call.Args) {
				scans[q] = -1 // scanned two ways
			} else {
				scans[q] = len(call.Args)
			}
		}
		return true
	})

	var queries []staffQuery
	var dynamic []string
	ast.Inspect(fn.Body, func(n ast.Node) bool {
		call, ok := n.(*ast.CallExpr)
		if !ok {
			return true
		}
		var arg ast.Expr
		if isQueryCall(call) {
			arg = call.Args[queryMethods[call.Fun.(*ast.SelectorExpr).Sel.Name]]
			// The wrapper's own call: its callers are checked instead.
			if id, ok := arg.(*ast.Ident); ok {
				if _, isParam := params[id.Name]; isParam && fn.Recv == nil {
					if _, wrapped := x.wrappers[pkg+"."+fn.Name.Name]; wrapped {
						return true
					}
				}
			}
		} else if p, callee := x.callee(call, pkg); callee != nil {
			i, ok := x.wrappers[p+"."+callee.Name.Name]
			if !ok || i >= len(call.Args) {
				return true
			}
			arg = call.Args[i]
		} else {
			return true
		}
		pos := x.fset.Position(call.Pos())
		at := fmt.Sprintf("%s:%d", filepath.ToSlash(pos.Filename), pos.Line)
		text, ok := x.eval(arg, sc, 0)
		if !ok {
			dynamic = append(dynamic, filepath.ToSlash(pos.Filename)+":"+fn.Name.Name)
			return true
		}
		count, counted := scans[call]
		if !counted {
			count = -1
		}
		queries = append(queries, staffQuery{at: at, sql: text, scans: count})
		if id, ok := arg.(*ast.Ident); ok {
			for _, suffix := range appended[id.Name] {
				more, ok := x.eval(suffix, sc, 0)
				if !ok {
					dynamic = append(dynamic, filepath.ToSlash(pos.Filename)+":"+fn.Name.Name)
					break
				}
				text += more
				queries = append(queries, staffQuery{at: at, sql: text, scans: count})
			}
		}
		return true
	})
	return queries, dynamic
}

// isQueryCall reports whether call is a database method that takes SQL, such as
// tx.QueryRowContext(ctx, query, ...), with enough arguments to hold the SQL.
func isQueryCall(call *ast.CallExpr) bool {
	sel, ok := call.Fun.(*ast.SelectorExpr)
	if !ok {
		return false
	}
	i, ok := queryMethods[sel.Sel.Name]
	return ok && len(call.Args) > i
}

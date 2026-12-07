"""Check the docs that the handbook renderer does not see.

The API index and OpenAPI 3.1 specification must list exactly the routes the staff server
registers, every OpenAPI component reference must resolve with no unused components, and
the local links in the README pages outside the handbook must resolve. render_handbook.py
--check covers every handbook chapter and every Graphviz diagram.
"""
from pathlib import Path
import re

ROOT = Path(__file__).resolve().parents[1]
STAFF = ROOT / "internal/staff"
INDEX = ROOT / "docs/api/README.md"
OPENAPI = ROOT / "docs/design/openapi.yaml"
# These pages are read on GitHub and are not handbook chapters.
LANDING_PAGES = [ROOT / "README.md", ROOT / "docs/README.md", ROOT / "site/README.md"]
FACILITY_PREFIX = "/v1/facilities/{facility}"
HTTP_METHODS = {"get", "post", "put", "patch", "delete", "head", "options"}


def server_routes():
    # Facility routes are written as "METHOD "+prefix+"/path"; session routes start with /v1/.
    routes = (STAFF / "routes.go").read_text()
    facility = set(re.findall(r'\.HandleFunc\("([A-Z]+) "\s*\+\s*prefix\s*\+\s*"([^"]+)"', routes))
    session = set(re.findall(r'\.HandleFunc\("([A-Z]+) (/v1/[^"]+)"', (STAFF / "server.go").read_text()))
    return facility | session


def documented_routes():
    # Only the first cell of an index row names a route, such as | `GET /tasks` | ... |.
    index = INDEX.read_text().split("## Endpoint index", 1)[1]
    return set(re.findall(r"^\| `([A-Z]+) (/[^`]+)` \|", index, re.MULTILINE))


def check_openapi(registered):
    """Validate docs/design/openapi.yaml using stdlib only (no PyYAML in .venv)."""
    if not OPENAPI.exists():
        raise SystemExit(f"Missing OpenAPI contract: {OPENAPI.relative_to(ROOT)}")
    lines = OPENAPI.read_text().splitlines()
    if not any(line.strip() == "openapi: 3.1.0" for line in lines[:5]):
        raise SystemExit(f"{OPENAPI.relative_to(ROOT)} must declare openapi: 3.1.0")

    section = None
    comp_kind = None
    current_path = None
    current_method = None
    in_responses = False
    openapi_routes = set()
    operations = {}
    defined_components = set()
    defined_schemes = set()

    for lineno, raw in enumerate(lines, 1):
        if not raw.strip() or raw.lstrip().startswith("#"):
            continue
        indent = len(raw) - len(raw.lstrip(" "))
        stripped = raw.strip()

        if indent == 0 and stripped.endswith(":"):
            section = stripped[:-1]
            comp_kind = None
            current_path = None
            current_method = None
            in_responses = False
            continue

        if section == "paths":
            if indent == 2 and stripped.startswith("/") and stripped.endswith(":"):
                current_path = stripped[:-1]
                current_method = None
                in_responses = False
            elif indent == 4 and current_path and stripped.endswith(":"):
                key = stripped[:-1]
                if key in HTTP_METHODS:
                    current_method = key.upper()
                    norm_path = (
                        current_path[len(FACILITY_PREFIX):]
                        if current_path.startswith(FACILITY_PREFIX)
                        else current_path
                    )
                    route = (current_method, norm_path)
                    if route in openapi_routes:
                        raise SystemExit(f"{OPENAPI.relative_to(ROOT)}:{lineno}: duplicate route {current_method} {current_path}")
                    openapi_routes.add(route)
                    operations[route] = {"op_id": None, "codes": set(), "raw_path": current_path}
                    in_responses = False
                else:
                    current_method = None
                    in_responses = False
            elif indent == 6 and current_method:
                if stripped.startswith("operationId:"):
                    op_id = stripped.split(":", 1)[1].strip().strip("'\"")
                    operations[(current_method, norm_path)]["op_id"] = op_id
                in_responses = stripped == "responses:"
            elif indent == 8 and current_method and in_responses:
                m = re.match(r"^['\"]?([1-5][0-9]{2}|default)['\"]?:", stripped)
                if m:
                    operations[(current_method, norm_path)]["codes"].add(m.group(1))

        elif section == "components":
            if indent == 2 and stripped.endswith(":"):
                comp_kind = stripped[:-1]
            elif indent == 4 and comp_kind and stripped.endswith(":"):
                name = stripped[:-1]
                if comp_kind == "securitySchemes":
                    defined_schemes.add(name)
                elif comp_kind in {"schemas", "parameters", "headers", "responses"}:
                    defined_components.add(f"#/components/{comp_kind}/{name}")

    # 1. Exact route parity with server_routes().
    missing = registered - openapi_routes
    stale = openapi_routes - registered
    if missing or stale:
        errs = [f"  undocumented: {m} {p}" for m, p in sorted(missing)]
        errs += [f"  not served:   {m} {p}" for m, p in sorted(stale)]
        raise SystemExit(f"{OPENAPI.relative_to(ROOT)} is out of step with the server:\n" + "\n".join(errs))

    # 2. Unique operationId + 2xx / 4xx response coverage on every operation.
    seen_ids = {}
    problems = []
    for route, info in sorted(operations.items()):
        method, path = route
        op_id = info["op_id"]
        if not op_id:
            problems.append(f"  missing operationId: {method} {info['raw_path']}")
        elif op_id in seen_ids:
            problems.append(f"  duplicate operationId {op_id!r}: {method} {info['raw_path']} and {seen_ids[op_id]}")
        else:
            seen_ids[op_id] = f"{method} {info['raw_path']}"
        if not any(c.startswith("2") for c in info["codes"]):
            problems.append(f"  missing 2xx response: {method} {info['raw_path']}")
        if route != ("GET", "/v1/health") and not any(c.startswith("4") for c in info["codes"]):
            problems.append(f"  missing 4xx response: {method} {info['raw_path']}")

    # 3. Every $ref resolves and every component is referenced at least once.
    text = OPENAPI.read_text()
    refs = set(re.findall(r"\$ref:\s*['\"]?(#/components/[^'\"\s}]+)", text))
    for ref in sorted(refs - defined_components):
        problems.append(f"  unresolved $ref: {ref}")
    for comp in sorted(defined_components - refs):
        problems.append(f"  unused component: {comp}")
    if "sessionCookie" not in defined_schemes:
        problems.append("  missing securityScheme: sessionCookie")

    if problems:
        raise SystemExit(f"{OPENAPI.relative_to(ROOT)} failed validation:\n" + "\n".join(problems))
    return len(openapi_routes), len(defined_components)


def heading_anchors(page):
    # GitHub lowercases a heading, drops punctuation and joins words with hyphens.
    anchors = set()
    for line in page.read_text().splitlines():
        if line.startswith("#"):
            text = re.sub(r"[^\w\s-]", "", line.lstrip("#").strip().lower())
            anchors.add(re.sub(r"\s", "-", text))
    return anchors


def broken_links(page):
    for target in re.findall(r"\]\(([^)\s]+)\)", page.read_text()):
        if re.match(r"[a-z]+:", target):
            continue
        path, _, anchor = target.partition("#")
        resolved = (page.parent / path).resolve() if path else page
        if not resolved.exists():
            yield f"{page.relative_to(ROOT)}: {target} does not exist"
        elif anchor and resolved.suffix == ".md" and anchor not in heading_anchors(resolved):
            yield f"{page.relative_to(ROOT)}: {target} has no such heading"


def main():
    broken = [problem for page in LANDING_PAGES for problem in broken_links(page)]
    if broken:
        raise SystemExit("Broken links:\n  " + "\n  ".join(broken))
    registered, documented = server_routes(), documented_routes()
    missing, stale = registered - documented, documented - registered
    if missing or stale:
        lines = [f"  undocumented: {m} {p}" for m, p in sorted(missing)]
        lines += [f"  not served:   {m} {p}" for m, p in sorted(stale)]
        raise SystemExit(f"{INDEX.relative_to(ROOT)} is out of step with the server:\n" + "\n".join(lines))
    oa_routes, oa_components = check_openapi(registered)
    print(
        f"Checked the API index and OpenAPI 3.1 contract against all {len(registered)} registered routes "
        f"({oa_routes} operations, {oa_components} components) and the links in {len(LANDING_PAGES)} README pages."
    )


if __name__ == "__main__":
    main()

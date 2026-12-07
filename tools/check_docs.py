"""Check the docs that the handbook renderer does not see.

The API index and OpenAPI 3.1 specification must list exactly the routes the staff server
registers, every OpenAPI component reference must resolve with no unused components, and
the local links in the README pages outside the handbook must resolve. render_handbook.py
--check covers every handbook chapter and every Graphviz diagram.
"""
from pathlib import Path
import re

from openapi_contract import ContractError, read_contract, registered_routes

ROOT = Path(__file__).resolve().parents[1]
INDEX = ROOT / "docs/api/README.md"
# These pages are read on GitHub and are not handbook chapters.
LANDING_PAGES = [ROOT / "README.md", ROOT / "docs/README.md", ROOT / "site/README.md"]
FACILITY_PREFIX = "/v1/facilities/{facility}"


def documented_routes():
    # Only the first cell of an index row names a route, such as | `GET /tasks` | ... |.
    index = INDEX.read_text().split("## Endpoint index", 1)[1]
    return set(re.findall(r"^\| `([A-Z]+) (/[^`]+)` \|", index, re.MULTILINE))


def check_openapi(contract, registered):
    contract.check_routes(registered)
    contract.check_schemas()
    seen_ids = set()
    problems = []
    for route, operation in sorted(contract.operations.items()):
        op_id = operation.get("operationId")
        if not op_id:
            problems.append(f"{route}: missing operationId")
        elif op_id in seen_ids:
            problems.append(f"{route}: duplicate operationId {op_id!r}")
        seen_ids.add(op_id)
        codes = operation.get("responses", {})
        if not any(code.startswith("2") for code in codes):
            problems.append(f"{route}: missing success response")
        if route != "GET /v1/health" and not any(code.startswith("4") for code in codes):
            problems.append(f"{route}: missing error response")
        for status, description in codes.items():
            response = contract.resolve(description)
            if status == "204":
                if response.get("content"):
                    problems.append(f"{route} {status}: no-content response declares a body")
            elif not response.get("content", {}).get("application/json", {}).get("schema"):
                problems.append(f"{route} {status}: response needs a JSON schema")
    components = contract.document["components"]
    defined = {f"#/components/{kind}/{name}"
               for kind, values in components.items() if kind != "securitySchemes"
               for name in values}
    visited = set()

    def visit(node):
        if isinstance(node, dict):
            reference = node.get("$ref")
            if reference is not None and reference not in visited:
                visited.add(reference)
                if reference in defined:
                    visit(contract.resolve(node))
                else:
                    problems.append(f"Unresolved component reference: {reference}")
            for key, value in node.items():
                if key != "components":
                    visit(value)
        elif isinstance(node, list):
            for item in node:
                visit(item)

    visit(contract.document)
    problems.extend(f"Unused component: {name}" for name in sorted(defined - visited))
    if "sessionCookie" not in components.get("securitySchemes", {}):
        problems.append("missing securityScheme: sessionCookie")
    if problems:
        raise ContractError("OpenAPI validation failed:\n  " + "\n  ".join(problems))
    return len(contract.operations), len(defined)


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
    actual = registered_routes()
    registered = {
        (method, path.removeprefix(FACILITY_PREFIX))
        for method, path in (route.split(" ", 1) for route in actual)
    }
    documented = documented_routes()
    missing, stale = registered - documented, documented - registered
    if missing or stale:
        lines = [f"  undocumented: {m} {p}" for m, p in sorted(missing)]
        lines += [f"  not served:   {m} {p}" for m, p in sorted(stale)]
        raise SystemExit(f"{INDEX.relative_to(ROOT)} is out of step with the server:\n" + "\n".join(lines))
    oa_routes, oa_components = check_openapi(read_contract(), actual)
    print(
        f"Checked the API index and OpenAPI 3.1 contract against all {len(registered)} registered routes "
        f"({oa_routes} operations, {oa_components} components) and the links in {len(LANDING_PAGES)} README pages."
    )


if __name__ == "__main__":
    try:
        main()
    except ContractError as error:
        raise SystemExit(str(error)) from None

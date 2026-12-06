"""Check the docs that the handbook renderer does not see.

The API index must list exactly the routes the staff server registers, and the local links
in the README pages outside the handbook must resolve. render_handbook.py --check covers
every handbook chapter.
"""
from pathlib import Path
import re

ROOT = Path(__file__).resolve().parents[1]
STAFF = ROOT / "internal/staff"
INDEX = ROOT / "docs/api/README.md"
# These pages are read on GitHub and are not handbook chapters.
LANDING_PAGES = [ROOT / "README.md", ROOT / "docs/README.md", ROOT / "site/README.md"]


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
    print(f"Checked the API index against all {len(registered)} registered routes and the links in {len(LANDING_PAGES)} README pages.")


if __name__ == "__main__":
    main()

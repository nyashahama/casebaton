"""Build or check the portable design handbook from its Markdown and DOT sources."""
import argparse
from base64 import b64encode
from html import escape
from pathlib import Path
import subprocess
from urllib.parse import urlsplit
from xml.etree import ElementTree as ET

import markdown


ROOT = Path(__file__).resolve().parents[1]
DOCS = ROOT / "docs"
HANDBOOK = DOCS / "handbook.html"
TOOLS = ROOT / "tools"
# Each entry sets the chapter's link ID, source file and name in the contents.
CHAPTERS = [
    ("overview", "docs/overview.md", "Overview"),
    ("design-index", "docs/design/README.md", "Design v2.0 index"),
    ("01-context", "docs/design/01-context.md", "01 · Context and scope"),
    ("02-use-cases", "docs/design/02-use-cases.md", "02 · Use cases and stories"),
    ("03-quality", "docs/design/03-quality.md", "03 · Quality attributes"),
    ("04-feasibility", "docs/design/04-feasibility.md", "04 · Feasibility and evaluation"),
    ("05-architecture", "docs/design/05-architecture.md", "05 · Architecture and ADRs"),
    ("06-data", "docs/design/06-data.md", "06 · Data model"),
    ("07-rules", "docs/design/07-rules.md", "07 · Domain rules and protocol"),
    ("08-interfaces", "docs/design/08-interfaces.md", "08 · Interfaces and contracts"),
    ("09-interaction", "docs/design/09-interaction.md", "09 · Interaction and workspaces"),
    ("10-security", "docs/design/10-security.md", "10 · Security, privacy and safety"),
    ("11-operations", "docs/design/11-operations.md", "11 · Operations and verification"),
    ("12-events", "docs/design/12-events.md", "12 · Events, receipts and audit"),
    ("13-flows", "docs/design/13-flows.md", "13 · Flows and sequences"),
    ("14-domain", "docs/design/14-domain.md", "14 · Domain specifications"),
    ("15-jobs", "docs/design/15-jobs.md", "15 · Background jobs and workers"),
    ("16-web", "docs/design/16-web.md", "16 · Web service implementation"),
    ("17-frontend", "docs/design/17-frontend.md", "17 · Frontend implementation"),
    ("18-runtime", "docs/design/18-runtime.md", "18 · Runtime and test harness"),
    ("repo-layout", "docs/design/repo-layout.md", "Repository layout"),
    ("setup", "docs/design/setup.md", "Site setup and qualification"),
    ("requirements", "docs/requirements.md", "Functional requirements"),
    ("api", "docs/api/README.md", "Staff API"),
    ("api-lists", "docs/api/lists-and-sources.md", "API: lists and sources"),
    ("api-intake", "docs/api/intake.md", "API: verified intake"),
    ("api-work", "docs/api/work-and-evidence.md", "API: work and evidence"),
    ("api-clinical-review", "docs/api/clinical-review.md", "API: clinical list review"),
    ("api-offers", "docs/api/openings-and-offers.md", "API: openings and offers"),
    ("api-moves", "docs/api/moves-and-contact.md", "API: moves and contact"),
    ("api-outcomes", "docs/api/outcomes-and-reports.md", "API: outcomes and reports"),
    ("api-recovery", "docs/api/recovery-and-export.md", "API: recovery and export"),
    ("api-site", "docs/api/site-administration.md", "API: site administration and email"),
    ("facility-setup", "docs/facility-setup.md", "Run a single facility"),
    ("backup-restore", "docs/backup-restore.md", "Back up and restore a facility"),
    ("development", "DEVELOPMENT.md", "Developer workflow"),
    ("contributing", "CONTRIBUTING.md", "Contributing"),
    ("database", "db/README.md", "Database schema"),
    ("sources", "docs/design/sources.md", "Source notes"),
    ("glossary", "docs/glossary.md", "Glossary"),
]


def output(path, content, check):
    # In check mode, a changed byte means the saved copy needs a rebuild.
    if check:
        if not path.exists() or path.read_bytes() != content:
            raise SystemExit(f"Rebuild required: {path.relative_to(ROOT)}")
    elif not path.exists() or path.read_bytes() != content:
        path.write_bytes(content)


def data_url(mime, content):
    # Carry the file inside the page so it opens offline.
    return f"data:{mime};base64,{b64encode(content).decode('ascii')}"


def resolve_reference(link, attr, source, chapter_paths, anchors, links):
    raw = link.get(attr)
    if not raw:
        return
    url = urlsplit(raw)
    if url.scheme:
        if url.scheme != "https" or not url.netloc:
            raise ValueError(f"Unexpected external reference in {source}: {raw}")
        links.add(raw)
        return
    # A link can start in a chapter's folder or point to a heading on the same page.
    target = (source.parent / url.path).resolve() if url.path else source
    if not target.is_relative_to(ROOT):
        raise ValueError(f"Reference outside the repository: {raw}")
    if target == HANDBOOK:
        link.set(attr, "#overview")
    elif target in chapter_paths:
        slug = chapter_paths[target]
        key = f"{slug}--{url.fragment}" if url.fragment else slug
        link.set(attr, "#" + key)
        anchors.add(key)
    elif target.is_file() and target.suffix == ".svg":
        link.set(attr, data_url("image/svg+xml", target.read_bytes()))
    elif target.is_file() and target.suffix in {".py", ".sql", ".yaml", ".example"}:
        # Keep the source bytes and filename when a reader downloads the example or contract.
        link.set(attr, data_url("text/plain;charset=utf-8", target.read_bytes()))
        link.set("download", target.name)
    else:
        raise ValueError(f"Missing or unsupported reference in {source}: {raw}")


def wrap_element(parent, item, tag, attrs):
    # Put the wrapper where the original diagram or table sat.
    position = list(parent).index(item)
    parent.remove(item)
    wrapper = ET.Element(tag, attrs)
    wrapper.append(item)
    parent.insert(position, wrapper)
    return wrapper


def render_chapter(slug, source, chapter_paths, anchors, ids, links):
    content = markdown.markdown(source.read_text(), extensions=["tables", "fenced_code", "toc"])
    article = ET.fromstring(f'<article id="{slug}">{content}</article>')
    for element in article.iter():
        heading_id = element.get("id")
        if heading_id and element is not article:
            # Two chapters can use the same heading. Give each link its own target.
            new_id = f"{slug}--{heading_id}"
            if new_id in ids:
                raise ValueError(f"Duplicate heading: {new_id}")
            element.set("id", new_id)
            ids.add(new_id)
        if element.tag.startswith("h") and element.tag[1:].isdigit() and slug != "overview":
            element.tag = "h" + str(min(6, int(element.tag[1:]) + 1))
        if element.tag in {"a", "img"}:
            attr = "href" if element.tag == "a" else "src"
            resolve_reference(element, attr, source, chapter_paths, anchors, links)

    if slug == "overview":
        intro = article.findall("p")
        intro[0].set("class", "summary")
        intro[1].set("class", "lead")
        # The offline edition already is the handbook linked from the README.
        for paragraph in intro:
            if paragraph.find("a[@href='#overview']") is not None:
                article.remove(paragraph)
    for parent in list(article.iter()):
        for item in list(parent):
            if item.tag == "table":
                first = item.find("./thead/tr/th")
                name = "".join(first.itertext()) if first is not None else "Data"
                wrap = wrap_element(parent, item, "div", {
                    "class": "table-scroll", "tabindex": "0", "role": "region",
                    "aria-label": f"Table beginning with {name}",
                })
                if name == "Authoritative readback":
                    # The recovery picker reads its answers from this table.
                    wrap.set("data-readback", "true")
            elif item.tag == "p" and len(item) == 1 and item[0].tag == "img":
                item.tag = "figure"
                diagram = item[0]
                caption = diagram.attrib.pop("title", diagram.get("alt", ""))
                wrap_element(item, diagram, "div", {
                    "class": "diagram", "tabindex": "0", "role": "region",
                    "aria-label": "Illustration",
                })
                ET.SubElement(item, "figcaption").text = caption
    return ET.tostring(article, encoding="unicode", method="html")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args()
    diagrams = sorted((DOCS / "diagrams").glob("*.dot"))
    for graph in diagrams:
        svg = subprocess.check_output(["dot", "-Tsvg", str(graph)])
        output(graph.with_suffix(".svg"), svg, args.check)
    chapter_paths = {(ROOT / name).resolve(): slug for slug, name, _ in CHAPTERS}
    # Every page under docs/ is a chapter, except the index that links them for GitHub readers.
    on_disk = set(DOCS.rglob("*.md")) - {DOCS / "README.md"}
    if not on_disk <= set(chapter_paths):
        raise ValueError(f"Add these pages to CHAPTERS: {sorted(str(p.relative_to(ROOT)) for p in on_disk - set(chapter_paths))}")
    # Check internal links after every chapter has supplied its heading IDs.
    anchors, links = set(), set()
    ids = set(chapter_paths.values())
    pages = [
        render_chapter(slug, ROOT / name, chapter_paths, anchors, ids, links)
        for slug, name, _ in CHAPTERS
    ]
    if not anchors <= ids:
        raise ValueError(f"Unknown document anchors: {anchors - ids}")
    nav = "".join(f'<a href="#{slug}">{escape(title)}</a>' for slug, _, title in CHAPTERS)
    css = (TOOLS / "handbook.css").read_text()
    js = (TOOLS / "handbook.js").read_text()
    page = f"""<!doctype html>
<html lang="en-ZA"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>CaseBaton · Elective surgery system design</title><style>{css}</style></head>
<body><a class="skip" href="#overview">Skip to the design</a><div class="shell">
<aside class="rail"><a class="book" href="#overview">CaseBaton</a>
<p>System design · December 2026</p><nav aria-label="Design chapters">{nav}</nav></aside>
<details class="mobile"><summary>Design contents</summary><nav aria-label="Mobile design chapters">{nav}</nav></details>
<main>{''.join(pages)}</main></div><script>{js}</script></body></html>
"""
    output(HANDBOOK, page.encode(), args.check)
    print(f"{'Checked' if args.check else 'Built'} {len(pages)} chapters, {len(diagrams)} diagrams, "
          f"{len(links)} distinct external references and all local links.")


if __name__ == "__main__":
    main()

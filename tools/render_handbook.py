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
TOOLS = ROOT / "tools"
CHAPTERS = [
    ("overview", "README.md", "Overview"),
    ("booking-protocol", "design/booking-protocol.md", "Booking protocol"),
    ("service", "design/service.md", "Service and workstations"),
    ("list-and-funding", "design/list-and-funding.md", "List imports and funding checks"),
    ("architecture", "design/architecture.md", "System architecture"),
    ("records", "design/records.md", "Records and invariants"),
    ("interfaces", "design/interfaces.md", "Interfaces and contracts"),
    ("access-safety", "design/access-safety.md", "Access and clinical safety"),
    ("operations", "design/operations.md", "Deployment and operations"),
    ("evaluation", "design/evaluation.md", "Evaluation and delivery"),
    ("decisions", "design/decisions.md", "Architecture decisions"),
    ("development", "DEVELOPMENT.md", "Developer workflow"),
    ("database", "db/README.md", "Database schema"),
    ("verification", "design/verification.md", "Verification and risks"),
    ("sources", "design/sources.md", "Source notes"),
]


def output(path, content, check):
    if check:
        if not path.exists() or path.read_bytes() != content:
            raise SystemExit(f"Rebuild required: {path.relative_to(ROOT)}")
    elif not path.exists() or path.read_bytes() != content:
        path.write_bytes(content)


def data_url(mime, content):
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
    target = (source.parent / url.path).resolve() if url.path else source
    if not target.is_relative_to(ROOT):
        raise ValueError(f"Reference outside design directory: {raw}")
    if target == ROOT / "handbook.html":
        link.set(attr, "#overview")
    elif target in chapter_paths:
        slug = chapter_paths[target]
        key = f"{slug}--{url.fragment}" if url.fragment else slug
        link.set(attr, "#" + key)
        anchors.add(key)
    elif target.is_file() and target.suffix == ".svg":
        link.set(attr, data_url("image/svg+xml", target.read_bytes()))
    elif target.is_file() and target.suffix in {".py", ".sql"}:
        link.set(attr, data_url("text/plain;charset=utf-8", target.read_bytes()))
        link.set("download", target.name)
    else:
        raise ValueError(f"Missing or unsupported reference in {source}: {raw}")


def wrap_element(parent, item, tag, attrs):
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
    diagrams = sorted((ROOT / "diagrams").glob("*.dot"))
    for graph in diagrams:
        svg = subprocess.check_output(["dot", "-Tsvg", str(graph)])
        output(graph.with_suffix(".svg"), svg, args.check)
    chapter_paths = {(ROOT / name).resolve(): slug for slug, name, _ in CHAPTERS}
    listed = {path for path in chapter_paths if path.parent == ROOT / "design"}
    if listed != set((ROOT / "design").glob("*.md")):
        raise ValueError("Chapter index and design directory differ")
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
    output(ROOT / "handbook.html", page.encode(), args.check)
    print(f"{'Checked' if args.check else 'Built'} {len(pages)} chapters, {len(diagrams)} diagrams, "
          f"{len(links)} distinct external references and all local links.")


if __name__ == "__main__":
    main()

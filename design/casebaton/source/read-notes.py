"""Render the two Markdown review notes locally, including a linked outline."""

import base64
import html
import os
from pathlib import Path
import markdown

root = Path(os.environ.get("DESIGN", "..")).resolve()
font = base64.b64encode((root / "assets/inter.woff2").read_bytes()).decode("ascii")
style = """
@font-face{font-family:Inter;src:url(data:font/woff2;base64,FONT) format('woff2');font-weight:100 900}
*{box-sizing:border-box}
html{font:16px/1.64 Inter,Arial,sans-serif;letter-spacing:-.018em;color:#15213a;background:#fff;scroll-padding-top:90px}
body{margin:auto}
a{color:#0649cf;text-underline-offset:3px;text-decoration-thickness:1px;overflow-wrap:anywhere}
a:hover{text-decoration:underline}
a:focus-visible{outline:3px solid #6ba8fe;outline-offset:3px;border-radius:3px}
header{border-bottom:1px solid #e3ebf7;position:sticky;top:0;background:white;z-index:1}
header div,main{max-width:1170px;padding:0 30px;margin:auto}
header div{display:flex;align-items:center;gap:26px;height:66px}
header a{text-decoration:none;display:block;font-size:14px;font-weight:535;white-space:nowrap}
header a:first-child{font-size:19px;color:#0f1e37;font-weight:640;letter-spacing:-.055em;margin-right:auto}
header a:last-child{background:#144fe8;color:white;border-radius:25px;padding:9px 18px}
main{display:grid;grid-template-columns:220px minmax(0,810px);column-gap:60px;padding-top:74px;padding-bottom:100px}
nav{position:sticky;top:111px;align-self:start;border-left:1px solid #dae4f1;display:grid;font-size:14px;line-height:1.45}
nav p{font-size:12.5px;color:#405371;font-weight:580;letter-spacing:0;padding-left:16px;margin:0 0 10px}
nav a{padding:8px 16px;display:block;text-decoration:none;color:#485c78}
nav a:hover{color:#0649cf}
h1,h2,h3{margin:0;line-height:1.1;letter-spacing:-.048em;text-wrap:balance}
h1{font-size:clamp(38px,4.7vw,55px);font-weight:610}
h2{margin-top:54px;padding-top:20px;border-top:1px solid #dce6f2;font-size:clamp(26px,3.2vw,34px);font-weight:585}
h3{font-size:22px;margin-top:32px;font-weight:585}
h2:target{color:#084cd8}
p,ol{margin:18px 0;color:#384b67}
strong{font-weight:615;color:#14223b}
ol{padding-left:26px}
li{padding-left:6px;margin:11px 0}
li::marker{color:#144fe8}
table{width:100%;border-spacing:0;border-collapse:collapse;font-size:15px;line-height:1.55;margin-top:24px}
th,td{padding:15px;text-align:left;vertical-align:top;border-bottom:1px solid #dee6ef}
th{background:#f1f6fd;font-weight:600}
td{color:#35455e}
td:first-child{color:#172741;width:33%;font-weight:480}
code{font:90%/1.56 ui-monospace,'DejaVu Sans Mono',monospace;letter-spacing:-.02em;border-radius:5px;padding:1px 5px;background:#edf3f9;overflow-wrap:anywhere}
pre{max-width:100%;overflow:auto;border-radius:15px;background:#101f35;padding:20px}
pre code{color:#edfaff;background:transparent;padding:0;font-size:13px}
small{color:#617088}
@media(max-width:919px){main{display:block;padding-top:42px}nav{position:static;margin-bottom:24px;display:flex;gap:5px;flex-wrap:wrap;border:0}nav p{display:none}nav a{padding:5px 11px;border-radius:30px;background:#f0f5fb;font-size:13px}}
@media(max-width:600px){
 html{font-size:15px}
 header div,main{padding-inline:20px}
 header div{gap:12px;height:59px}
 header a{font-size:13px}
 header a:first-child{font-size:17px}
 header a:last-child{padding:7px 10px}
 main{padding-top:25px}
 nav{display:flex}
 h1{font-size:35px}
 h2{margin-top:34px}
 table,tbody,tr,td{display:block;width:100%}
 thead{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
 th,td{padding:0;border:none}
 td:first-child{width:100%;font-weight:595;margin-bottom:8px}
 tr{border-top:1px solid #dce6f2;padding:17px 0}
 pre{padding:16px}
}
""".replace("FONT", font)
for file, label, other, alternate in [
    ("Research", "Design notes", "Verification", "Checks"),
    ("Verification", "Checks and limits", "Research", "Research"),
]:
    md = markdown.Markdown(extensions=["toc", "fenced_code", "tables"])
    content = md.convert((root / (file + ".md")).read_text())
    content = content.replace('href="' + other + '.md"', 'href="' + other + '.html"')
    contents = "".join(
        '<a href="#' + html.escape(h["id"]) + '">' + html.escape(h["name"]) + "</a>"
        for h in md.toc_tokens[0]["children"]
    )
    target = root / (file + ".html")
    target.write_text(f"""<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow"><meta name="referrer" content="no-referrer">
<meta http-equiv="Content-Security-Policy" content="default-src 'none';style-src 'unsafe-inline';font-src data:;img-src data:;base-uri 'none'">
<title>{label} · CaseBaton</title><style>{style}</style></head>
<body><header><div><a href="Design.html">CaseBaton</a><a href="{other}.html">{alternate}</a><a href="CaseBaton.html">Try the list ↗</a></div></header>
<main><nav aria-label="On this page"><p>{label}</p>{contents}</nav><article>{content}</article></main></body></html>""")
    print(target.name, len(md.toc_tokens[0]["children"]), "sections")

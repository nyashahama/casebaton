"""Render the two Markdown review notes locally, including a linked outline."""

import base64
import html
import os
from pathlib import Path
import markdown

root = Path(os.environ.get("DESIGN", "..")).resolve()
font = base64.b64encode((root / "assets/inter.woff2").read_bytes()).decode("ascii")
display = base64.b64encode((root / 'assets/newsreader.woff2').read_bytes()).decode('ascii')
logo = base64.b64encode((root / 'identity/logo/signature-ink.svg').read_bytes()).decode('ascii')
symbol = base64.b64encode((root / 'assets/casebaton.svg').read_bytes()).decode('ascii')
style = """
@font-face{font-family:Newsreader;src:url(data:font/woff2;base64,DISPLAY) format('woff2');font-weight:300 500}
@font-face{font-family:Inter;src:url(data:font/woff2;base64,FONT) format('woff2');font-weight:100 900}
*{box-sizing:border-box}
html{font:16px/1.64 Inter,Arial,sans-serif;letter-spacing:-.018em;color:#09362e;background:#faf9f4;scroll-padding-top:90px}
body{margin:auto}
a{color:#0b5c4a;text-underline-offset:3px;text-decoration-thickness:1px;overflow-wrap:anywhere}
a:hover{text-decoration:underline}
a:focus-visible{outline:3px solid #0b5c4a;outline-offset:3px;border-radius:3px}
header{border-bottom:1px solid #d6ded6;position:sticky;top:0;background:#faf9f4;z-index:1}
header div,main{max-width:1170px;padding:0 30px;margin:auto}
header div{display:flex;align-items:center;gap:26px;height:66px}
header a{text-decoration:none;display:block;font-size:14px;font-weight:535;white-space:nowrap}
header a:first-child{font-size:19px;color:#09362e;font-weight:640;letter-spacing:-.055em;margin-right:auto}
header a:last-child{background:#09362e;color:white;border-radius:7px;padding:9px 18px}
main{display:grid;grid-template-columns:220px minmax(0,810px);column-gap:60px;padding-top:74px;padding-bottom:100px}
nav{position:sticky;top:111px;align-self:start;border-left:1px solid #d6ded6;display:grid;font-size:14px;line-height:1.45}
nav p{font-size:12.5px;color:#3c5349;font-weight:580;letter-spacing:0;padding-left:16px;margin:0 0 10px}
nav a{padding:8px 16px;display:block;text-decoration:none;color:#435e52}
nav a:hover{color:#0b5c4a}
h1,h2,h3{margin:0;line-height:1.1;letter-spacing:-.048em;text-wrap:balance}
h1,h2{font-family:Newsreader,Georgia,serif;letter-spacing:-.035em;font-weight:460}
h1{font-size:clamp(42px,5.1vw,69px)}
header a:first-child img{display:block;max-width:100%;height:auto;width:154px}
h2{margin-top:54px;padding-top:20px;border-top:1px solid #c9d6cc;font-size:clamp(31px,3.2vw,42px);font-weight:480}
h3{font-size:22px;margin-top:32px;font-weight:585}
h2:target{color:#0b5c4a}
p,ol{margin:18px 0;color:#314e45}
strong{font-weight:615;color:#09362e}
ol{padding-left:26px}
li{padding-left:6px;margin:11px 0}
li::marker{color:#09362e}
table{width:100%;border-spacing:0;border-collapse:collapse;font-size:15px;line-height:1.55;margin-top:24px}
th,td{padding:15px;text-align:left;vertical-align:top;border-bottom:1px solid #d6ded6}
th{background:#e4ede5;font-weight:600}
td{color:#344b44}
td:first-child{color:#09362e;width:33%;font-weight:480}
code{font:90%/1.56 ui-monospace,'DejaVu Sans Mono',monospace;letter-spacing:-.02em;border-radius:5px;padding:1px 5px;background:#ecf0eb;overflow-wrap:anywhere}
pre{max-width:100%;overflow:auto;border-radius:10px;background:#09362e;padding:20px}
pre code{color:#faf9f4;background:transparent;padding:0;font-size:13px}
small{color:#465e57}
nav details{display:none}
@media(max-width:919px){
 main{display:block;padding-top:35px}
 nav{position:static;margin-bottom:28px;display:block;border:0}
 nav .outline{display:none}
 nav details{display:block;border-bottom:1px solid #c9d6cc;padding-bottom:8px}
 nav details[open]{padding-bottom:14px}
 nav summary{display:flex;align-items:center;gap:9px;cursor:pointer;min-height:44px;font-size:14px;font-weight:570}
 nav summary::-webkit-details-marker{display:none}
 nav summary::before{content:"";display:block;background:#ff5b28;width:17px;height:6px;transform:rotate(-30deg);border-radius:4px}
 nav summary::after{content:"";display:block;width:7px;height:7px;border-bottom:1.5px solid;border-right:1.5px solid;transform:rotate(45deg);margin:0 6px 3px auto}
 nav details[open] summary::after{transform:rotate(-135deg);margin-top:6px}
 nav summary:focus-visible{outline:3px solid #0b5c4a;outline-offset:1px}
 nav a{padding:10px 0 10px 26px;text-decoration:underline;text-underline-offset:4px}
}
@media(max-width:600px){
 html{font-size:15px}
 header div,main{padding-inline:20px}
 header div{height:59px}
 header a{font-size:13px}
 header a:first-child img{width:min(28vw,118px)}
 header div{padding-inline:13px;gap:10px}
 header a:last-child{padding:7px 10px}
 main{padding-top:12px}
 h1{font-size:35px}
 h2{margin-top:34px}
 table,tbody,tr,td{display:block;width:100%}
 thead{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
 th,td{padding:0;border:none}
 td:first-child{width:100%;font-weight:595;margin-bottom:8px}
 tr{border-top:1px solid #c9d6cc;padding:17px 0}
 pre{padding:16px}
}
""".replace("FONT", font).replace("DISPLAY", display)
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
<link rel="icon" type="image/svg+xml" href="data:image/svg+xml;base64,{symbol}"><title>{label} · CaseBaton</title><style>{style}</style></head>
<body><header><div><a href="Design.html"><img src="data:image/svg+xml;base64,{logo}" alt="CaseBaton design review" width="154" height="25"></a><a href="{other}.html">{alternate}</a><a href="CaseBaton.html">Try the list ↗</a></div></header>
<main><nav aria-label="On this page"><div class="outline"><p>{label}</p>{contents}</div><details><summary>On this page</summary>{contents}</details></nav><article>{content}</article></main></body></html>""")
    print(target.name, len(md.toc_tokens[0]["children"]), "sections")

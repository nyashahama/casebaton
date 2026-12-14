"""Render the candidate Markdown without sending private repository text to a server."""

import base64
import mimetypes
import re
from pathlib import Path
from urllib.parse import urlsplit
import markdown
import sys

studio = Path(__file__).resolve().parents[1]
kit = studio / "repository"
reference = Path(sys.argv[1]).resolve()
host = "https://github.com/nyashahama/casebaton/"
md = (kit / "README.md").read_text()


def embed(p):
    raw = p.read_bytes()
    return "data:" + mimetypes.guess_type(str(p))[0] + ";base64," + base64.b64encode(raw).decode("ascii")


def render(s):
    return markdown.markdown(s, extensions=["tables", "fenced_code", "toc"])


def rewrite(m):
    tag, target = m.groups()
    url = urlsplit(target)
    if url.scheme or not url.path:
        return m.group()
    rel = url.path
    dest = reference / rel
    if tag in ("src", "srcset"):
        file = kit / rel
        assert file.is_file(), file
        target = embed(file)
    elif rel.endswith("overview.mp4"):
        target = "#watch"
    elif rel.endswith("transcript.md"):
        target = "#transcript"
    elif rel.endswith("media-credits.md"):
        target = "#credits"
    elif rel == "media/overview.vtt":
        return f'href="{vtt}" download="CaseBaton.vtt"'
    else:
        assert dest.exists(), target
        target = host + ("tree/" if dest.is_dir() else "blob/") + "main/" + target
    return tag + '="' + target + '"'


body = re.sub(r'(href|src|srcset)="(.*?)"', rewrite, render(md))
# The private repository and documentation links are only opened when followed.
film = embed(studio / "film/CaseBaton-web.mp4")
vtt = "data:text/vtt;base64," + base64.b64encode(
    (kit / ".github/media/overview.vtt").read_bytes()
).decode("ascii")
transcript = render((kit / ".github/media/transcript.md").read_text())
credits = re.sub(
    r'(href|src|srcset)="(.*?)"', rewrite, render((kit / ".github/media-credits.md").read_text())
)
styles = """
*{box-sizing:border-box}
:root{color-scheme:light;--bg:#fff;--soft:#f6f8fa;--ink:#1f2328;--muted:#59636e;--link:#0969da;--border:#d1d9e0;--sub:#d1d9e0b3;--code:#818b981f}
html[data-theme=dark]{color-scheme:dark;--bg:#0d1117;--soft:#151b23;--ink:#f0f6fc;--muted:#9198a1;--link:#4493f8;--border:#3d444d;--sub:#3d444db3;--code:#656c7633}
body{font:16px/1.5 -apple-system,BlinkMacSystemFont,'Segoe UI','Noto Sans',Helvetica,Arial,sans-serif,'Apple Color Emoji','Segoe UI Emoji';margin:0;color:var(--ink);background:var(--bg)}
main,.top{width:min(924px,100% - 40px);margin:0 auto}
.top{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:18px 0;flex-wrap:wrap;font-size:14px}
.top strong{font-weight:600}.top small,.top span{font-size:13px;color:var(--muted)}.top>a{margin-left:auto}
button{font:inherit;font-weight:500;font-size:14px;cursor:pointer;background:var(--soft);border:1px solid var(--border);color:inherit;min-height:36px;padding:5px 12px;border-radius:7px}
button:hover{border-color:var(--muted)}
a{color:var(--link);text-decoration:underline;text-underline-offset:2px}
main{border:1px solid var(--border);border-radius:8px;overflow:hidden;margin-bottom:36px}
header{padding:14px 24px 13px;display:flex;align-items:center;gap:8px;font-size:14px;font-weight:600;border-bottom:1px solid var(--border);position:relative}
header:after{position:absolute;height:2px;content:'';background:#fd8c73;bottom:-1px;left:13px;width:109px;border-radius:2px}
article{padding:32px;overflow-wrap:break-word}
article>:first-child{margin-top:0}article>:last-child{margin-bottom:0}
h1,h2,h3{line-height:1.25;margin:24px 0 16px;font-weight:600}
h1,h2{border-bottom:1px solid var(--sub);padding-bottom:.3em;scroll-margin:16px}
h1{font-size:2em}h2{font-size:1.5em}
p,ol,ul,pre,table{margin:0 0 16px}li+li{margin-top:.25em}li>p{margin-top:16px}
strong{font-weight:600}
pre,code{font:85%/1.45 ui-monospace,SFMono-Regular,SF Mono,Menlo,Consolas,'Liberation Mono',monospace}
code{background:var(--code);padding:.2em .4em;border-radius:6px}
pre{padding:16px;overflow:auto;background:var(--soft);border-radius:6px}pre>code{font-size:100%;background:transparent;padding:0}
img,video{max-width:100%;height:auto;display:block}
table{display:block;overflow:auto;max-width:100%;width:max-content;border-collapse:collapse}
th,td{border:1px solid var(--border);padding:6px 13px}th{font-weight:600}tr:nth-child(2n){background:var(--soft)}
dialog{position:fixed;inset:0;border:1px solid var(--border);background:var(--bg);color:var(--ink);width:min(94vw,1050px);max-height:92svh;border-radius:10px;padding:0;overscroll-behavior:contain}
dialog::backdrop{background:#050810be}
dialog .bar{z-index:1;display:flex;align-items:center;justify-content:space-between;position:sticky;top:0;padding:12px 20px;gap:10px;background:var(--bg);border-bottom:1px solid var(--border)}
dialog article{max-width:790px;margin:auto}dialog video{display:block;width:100%}
@media(max-width:680px){
 main,.top{width:100%}main{border:0;border-radius:0}
 .top{padding:12px 16px;gap:8px 14px;border-bottom:1px solid var(--border)}
 .top b{display:none}.top>a{margin-left:0}.top button{margin-left:auto}
 header{padding-left:16px}header:after{left:7px}article{padding:20px 16px}
 th,td{padding:5px 8px}ol,ul{padding-left:1.5em}h1{font-size:1.6em}
}
"""
script = """
const theme=document.querySelector('[data-switch]');
function setTheme(dark){
 document.documentElement.dataset.theme=dark?'dark':'light';
 theme.textContent=dark?'Light mode':'Dark mode';
}
setTheme(matchMedia('(prefers-color-scheme:dark)').matches);
theme.addEventListener('click',()=>setTheme(document.documentElement.dataset.theme!=='dark'));
for (const id of ['watch','transcript','credits']){
 const dlg=document.getElementById(id),video=dlg.querySelector('video');
 let source;
 for(const trigger of document.querySelectorAll('a[href="#'+id+'"]')){
  trigger.setAttribute('aria-haspopup','dialog');
  trigger.onclick=event=>{
   event.preventDefault();
   source=trigger;
   dlg.showModal();
   dlg.scrollTop=0;
   if(video){
    video.querySelector('track').track.mode='showing';
    video.play().catch(()=>{});
   }
  };
 }
 dlg.querySelector('button').onclick=()=>dlg.close();
 dlg.onclose=()=>{if(video)video.pause();source?.focus({preventScroll:true})};
}
"""
html = (
    """<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="referrer" content="no-referrer"><meta name="robots" content="noindex,nofollow"><meta http-equiv="Content-Security-Policy" content="default-src 'none';style-src 'unsafe-inline';script-src 'unsafe-inline';media-src data:;img-src data:;base-uri 'none'">
<title>CaseBaton · Local GitHub README preview</title><style>"""
    + styles
    + '''</style></head>
<body><div class="top"><b>nyashahama / casebaton</b><span>Local preview</span><a href="'''
    + embed(kit / "README.md")
    + """" download="README.md">README.md</a><button type="button" data-switch>Dark mode</button></div>
<main><header><svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.3"><path d="M8 14c-1-1.5-3-2-7-2V2q5-1 7 1 2-2 7-1v10c-4 0-6 .5-7 2ZM8 3v11"/></svg>README</header><article>"""
    + body
    + '''</article></main>
<dialog id="watch" aria-label="CaseBaton overview"><div class="bar"><strong>Overview · Fictional records</strong><button>Close</button></div>
<video controls playsinline preload="none" src="'''
    + film
    + '''"><track kind="captions" label="English" srclang="en" default src="'''
    + vtt
    + """"></video></dialog>
<dialog id="transcript" aria-label="English transcript"><div class="bar"><strong>English transcript</strong><button>Close</button></div><article>"""
    + transcript
    + """</article></dialog>
<dialog id="credits" aria-label="Media credits"><div class="bar"><strong>Media credits</strong><button>Close</button></div><article>"""
    + credits
    + """</article></dialog>
<script>"""
    + script
    + """</script></body></html>"""
)
(studio / "GitHub.html").write_text(html)
print("GitHub.html", len(html), "characters")

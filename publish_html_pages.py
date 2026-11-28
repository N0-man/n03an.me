"""Publish standalone HTML pages alongside the Jupyter Book and index them.

Copies every ``*.html`` in SRC_DIR into OUT_DIR (the built book) and writes
``notes.html`` there, a list linking to each page, so no page path has to be
remembered. The index is generated on every build and is never committed.

Usage: python publish_html_pages.py [SRC_DIR] [OUT_DIR]
       python publish_html_pages.py html notebooks/_build/html
"""

import html
import shutil
import sys
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import quote

# index.html would overwrite the book homepage; notes.html is generated here.
RESERVED = {"index.html", "notes.html"}

STYLE = """
:root{color-scheme:light dark;--bg:#f5f6f8;--ink:#202a35;--muted:#596675;--line:#dce2e8;--accent:#175db3}
@media(prefers-color-scheme:dark){:root{--bg:#10151c;--ink:#e9eef4;--muted:#9aa7b5;--line:#2a3441;--accent:#6cb0ff}}
body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif}
main{max-width:720px;margin:0 auto;padding:48px 20px}
h1{font-size:26px;margin:0 0 4px}
p{color:var(--muted);margin:0 0 24px}
ul{list-style:none;margin:0;padding:0;border-top:1px solid var(--line)}
li{display:flex;flex-wrap:wrap;align-items:baseline;justify-content:space-between;gap:4px 16px;padding:14px 0;border-bottom:1px solid var(--line)}
a{color:var(--accent);font-weight:600;text-decoration:none}
a:hover{text-decoration:underline}
code{color:var(--muted);font-size:13px}
.empty{color:var(--muted)}
"""


class _TitleParser(HTMLParser):
    def __init__(self):
        super().__init__()
        self.in_title = False
        self.done = False
        self.title = ""

    def handle_starttag(self, tag, attrs):
        if tag == "title" and not self.done:
            self.in_title = True

    def handle_endtag(self, tag):
        if tag == "title" and self.in_title:
            self.in_title = False
            self.done = True

    def handle_data(self, data):
        if self.in_title:
            self.title += data


def page_title(path):
    parser = _TitleParser()
    parser.feed(path.read_text(encoding="utf-8", errors="replace"))
    return " ".join(parser.title.split()) or path.stem


def render_index(pages):
    items = "\n".join(
        f'<li><a href="{quote(name)}">{html.escape(title)}</a>'
        f"<code>{html.escape(name)}</code></li>"
        for title, name in pages
    ) or '<li class="empty">No pages yet.</li>'
    return (
        '<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n'
        '<meta name="viewport" content="width=device-width, initial-scale=1">\n'
        '<meta name="robots" content="noindex">\n<title>Notes</title>\n'
        f"<style>{STYLE}</style>\n</head>\n<body>\n<main>\n<h1>Notes</h1>\n"
        f"<p>Standalone pages published with this site.</p>\n<ul>\n{items}\n</ul>\n"
        "</main>\n</body>\n</html>\n"
    )


def main(argv):
    src = Path(argv[1] if len(argv) > 1 else "html")
    out = Path(argv[2] if len(argv) > 2 else "notebooks/_build/html")
    if not src.is_dir():
        sys.exit(f"error: source dir not found: {src}")
    if not out.is_dir():
        sys.exit(f"error: output dir not found: {out} (run `jb build` first)")

    pages = []
    for path in sorted(src.glob("*.html")):
        if path.name in RESERVED:
            print(f"warning: skipping reserved name {path.name}", file=sys.stderr)
            continue
        shutil.copy2(path, out / path.name)
        pages.append((page_title(path), path.name))
    pages.sort(key=lambda p: (p[0].lower(), p[1]))

    (out / "notes.html").write_text(render_index(pages), encoding="utf-8")
    print(f"published {len(pages)} page(s) and notes.html to {out}")


if __name__ == "__main__":
    main(sys.argv)

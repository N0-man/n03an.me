#!/usr/bin/env python3
"""Package the Latent Corpus app into the built book and brand the book's toolbar.

Usage: python publish_latent_corpus.py latent-corpus notebooks/_build/html

1. Copies <src>/dist/ to <out>/latent-corpus/ so the app is served at /latent-corpus/
   (dist/latent_corpus.html is also written as index.html, so the bare URL works),
   plus <src>/assets/latent-corpus-logo.svg.
2. In every generated book page, replaces the toolbar's "Download PDF" and "View Source"
   buttons with a Latent Corpus logo + name that links to /latent-corpus/. Links are
   relative to each page, so they work at any base path.

<src> is only read, never modified. Exits non-zero if an input is missing or the toolbar
markup was not found (e.g. after a quantecon-book-theme upgrade), so CI fails loudly.
"""
import re
import shutil
import sys
from pathlib import Path

APP_DIR = "latent-corpus"
LOGO = "assets/latent-corpus-logo.svg"
MARKER = "btn__latent-corpus"

# quantecon-book-theme 0.10.0 toolbar: the "Download PDF" <li>, a commented-out
# "View Source" <li>, then the live "View Source" <li>. The three are replaced as one block.
TOOLBAR = re.compile(
    r'[ \t]*<li data-tippy-content="Download PDF" onClick="window\.print\(\)">'
    r'<i data-feather="file"></i></li>\s*'
    r'<!--(?:(?!-->).)*-->\s*'
    r'<li data-tippy-content="View Source"><a [^>]*><i data-feather="github"></i></a></li>',
    re.S,
)

ITEM = (
    '<li class="' + MARKER + '"><a href="{base}' + APP_DIR + '/" title="Latent Corpus">'
    '<img src="{base}' + APP_DIR + '/' + LOGO + '" alt="" width="30" height="30">'
    "<span>Latent Corpus</span></a></li>"
)


def main(argv):
    if len(argv) != 3:
        sys.exit(__doc__)
    src, out = Path(argv[1]), Path(argv[2])
    dist, logo = src / "dist", src / LOGO
    for need in (dist / "latent_corpus.html", logo, out):
        if not need.exists():
            sys.exit(f"error: missing {need}")

    # 1. package the app
    dest = out / APP_DIR
    shutil.copytree(dist, dest, dirs_exist_ok=True)
    shutil.copy2(dist / "latent_corpus.html", dest / "index.html")
    (dest / "assets").mkdir(exist_ok=True)
    shutil.copy2(logo, dest / LOGO)
    print(f"copied {dist} -> {dest} (+ index.html, logo)")

    # 2. brand the book toolbar
    patched = already = 0
    missing = []
    for page in sorted(out.rglob("*.html")):
        if dest in page.parents:
            continue
        text = page.read_text(encoding="utf-8")
        if "qe-toolbar__links" not in text:
            continue  # standalone page (html/), no book toolbar
        if MARKER in text:
            already += 1
            continue
        base = "../" * (len(page.relative_to(out).parts) - 1)
        new, n = TOOLBAR.subn(lambda _: ITEM.format(base=base), text, count=1)
        if n:
            page.write_text(new, encoding="utf-8")
            patched += 1
        else:
            missing.append(page)
    print(f"toolbar: {patched} pages patched, {already} already patched")
    if missing or not (patched or already):
        sys.exit("error: toolbar markup not found in: " + (", ".join(map(str, missing[:5])) or "any page"))


if __name__ == "__main__":
    main(sys.argv)

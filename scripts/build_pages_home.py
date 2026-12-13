"""Build the mid-December Pages entry points in an existing Pages checkout.

Install the repository's Node dependencies for the standalone Lexa build.
Run with --site pointing to the gh-pages worktree. Other published assets
are maintained by the app's existing static build.
"""
import argparse
import base64
import hashlib
import re
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
STYLES = Path(__file__).resolve().parent / "pages"


def replace_once(text, old, new):
    if text.count(old) != 1:
        raise ValueError(f"Expected one build anchor: {old[:70]}")
    return text.replace(old, new, 1)


def csp_hash(content):
    digest = hashlib.sha256(content.encode()).digest()
    return "sha256-" + base64.b64encode(digest).decode()


def build(site, reader):
    app = site / "app"
    if not (app / "nabu.webmanifest").is_file():
        raise ValueError("Expected a Pages checkout containing the existing app.")
    # Build from the canonical shipped app, never from previously patched output.
    shell = (ROOT / "public/index.html").read_text()
    css = re.search(r"<style>(.*?)</style>", shell, flags=re.S).group(1)
    styled = css + "\n" + (STYLES / "app.css").read_text()
    shell = replace_once(shell, csp_hash(css), csp_hash(styled))
    shell = replace_once(shell, "<style>" + css + "</style>", "<style>" + styled + "</style>")
    book = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M12 6c-3-2-6-2-9-1v14c3-1 6-1 9 1 3-2 6-2 9-1V5c-3-1-6-1-9 1Zm0 0v14"/></svg>'
    entry = '<a class="pages-reader-link" href="../reader/" aria-label="Open passage reader">' + book + 'Reader</a>'
    shell = replace_once(shell, '<span class="breadcrumb">NABU</span>', entry + '<span class="breadcrumb">NABU</span>')
    shell = shell.replace('About Nabu &amp; the founders', 'About Nabu')
    worker = (ROOT / "public/nabu-sw.js").read_text()
    marker = re.search(r'data-nabu-build="([^"]+)"', shell).group(1)
    new_marker = marker + "-home-" + hashlib.sha256(shell.encode()).hexdigest()[:12]
    (app / "index.html").write_text(replace_once(shell, marker, new_marker))
    (app / "nabu-sw.js").write_text(replace_once(worker, marker, new_marker))

    page = reader.read_text()
    logo = base64.b64encode((ROOT / "public/nabu-icon.svg").read_bytes()).decode()
    brand = ('<div class="brand"><a class="reader-home" href="../app/" aria-label="Nabu home">'
             f'<img alt="" src="data:image/svg+xml;base64,{logo}"><span>nabu<span class="wordmark-dot">.</span></span></a>'
             '<h1>Reader</h1></div>')
    page = replace_once(page, '<div class="brand"><h1>Lexama</h1><span class="draft">Language map · preview</span></div>', brand)
    page = replace_once(page, '<title>Nabu · Lexama</title>', '<title>Reader · Nabu</title>')
    page = replace_once(page, '</head>', '<style>' + (STYLES / "reader.css").read_text() + '</style>\n</head>')
    destination = site / "reader"
    destination.mkdir(exist_ok=True)
    (destination / "index.html").write_text(page)
    # Keep one canonical app URL and one service-worker scope. Preserve links
    # carrying a view or import query and avoid adding a redirect to Back history.
    (site / "index.html").write_text("""<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Nabu</title><link rel="canonical" href="./app/">
<script>location.replace("./app/" + location.search + location.hash);</script>
<noscript><meta http-equiv="refresh" content="0; url=./app/"></noscript></head>
<body><a href="./app/">Open Nabu</a> · <a href="./reader/">Open the reader</a></body></html>
""")
    about = app / "about.html"
    contents = about.read_text()
    about.write_text(contents.replace('href="../">Open the reader', 'href="../reader/">Open the reader'))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--site", type=Path, required=True)
    parser.add_argument("--reader", type=Path, help="Use an existing standalone reader from this release")
    args = parser.parse_args()
    if args.reader:
        build(args.site.resolve(), args.reader)
    else:
        with tempfile.TemporaryDirectory() as temp:
            standalone = Path(temp) / "reader.html"
            subprocess.run([sys.executable, str(ROOT / "tools/build_lexa.py"), "--check", "--standalone", str(standalone)], check=True)
            build(args.site.resolve(), standalone)

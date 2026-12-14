"""
Build the navigation of the HTML docs.

    python scripts/build_docs.py [DOCS_DIR]     (default: <repo>/docs; also run by: python -m isac_uav docs)

For every hand-written page listed in docs/_nav.json it
  1. gives every <h2> an id (a slug of its text) so sections can be linked to,
  2. puts theme.css, nav-data.js and sidebar.js into <head> (between <!-- docs-nav --> markers),
  3. records the page title and its <h2> sections.
For the pdoc API pages (the "api" group) it injects the same files, so they get the same sidebar,
theme and fonts, and records each module's top-level members.
It then writes docs/nav-data.js: the tree the sidebar draws.

Pages can also be written in Markdown: if docs/_src/<page>.md exists for a listed <page>.html, the
HTML is generated from it (markdown2, which pdoc already installs). The first "# " heading becomes the
title, the paragraph right after it the subtitle; raw HTML such as <div class="note" markdown="1"> is
allowed. In _nav.json a "pages" entry may itself be {"title": ..., "pages": [...]} to nest groups.

Tree nodes look like {"label", "file", "id"?, "children"?}; a node with an "id" is a section anchor.
The script is idempotent. To add a page: write it, list it in docs/_nav.json, rerun.
"""
import html
import json
import os
import re
import sys

ROOT = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
DOCS = os.path.join(ROOT, "docs")

H2 = re.compile(r"<h2([^>]*)>(.*?)</h2>", re.S)
TAG = re.compile(r"<[^>]+>")
BLOCK = re.compile(r"<!-- docs-nav -->.*?<!-- /docs-nav -->\n?", re.S)
OLD_SCRIPTS = re.compile(r'<script src="[^"]*(?:nav-data|sidebar)\.js"></script>\n?')


def text_of(fragment):
    return html.unescape(TAG.sub("", fragment)).strip()


def short_label(text):
    """Sidebar label of a section: argument lists with commas shortened, e.g. f(a, b, c) -> f(...)."""
    return re.sub(r"\(([^()]*,[^()]*)\)", "(…)", text)


def slug(text, used):
    s = re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-") or "section"
    base, n = s, 2
    while s in used:
        s, n = f"{base}-{n}", n + 1
    used.add(s)
    return s


def inject(src, rel, pdoc=False):
    """(Re)write the block of shared files in <head>."""
    up = "../" * rel.count("/")
    src = OLD_SCRIPTS.sub("", BLOCK.sub("", src))
    block = ("<!-- docs-nav -->\n"
             f'<link rel="stylesheet" href="{up}theme.css">\n'
             f'<script src="{up}nav-data.js"></script>\n'
             f'<script src="{up}sidebar.js"{" data-pdoc" if pdoc else ""}></script>\n'
             "<!-- /docs-nav -->\n")
    return src.replace("</head>", block + "</head>", 1)


def save_if_changed(path, old, new):
    if new != old:
        with open(path, "w", encoding="utf-8") as f:
            f.write(new)


MD_PAGE = """<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{title}</title>
<link rel="stylesheet" href="{up}style.css">
</head>
<body>
<!-- generated from docs/_src/{src} by scripts/build_docs.py: edit the Markdown, not this file -->
<main>
{body}
</main>
</body>
</html>
"""


def render_markdown(rel):
    """docs/_src/<rel without .html>.md -> docs/<rel>, if the Markdown source exists."""
    src_rel = rel[:-5] + ".md"
    src = os.path.join(DOCS, "_src", src_rel)
    if not os.path.exists(src):
        return
    import markdown2
    text = open(src, encoding="utf-8").read()
    body = markdown2.markdown(text, extras=["tables", "fenced-code-blocks", "code-friendly", "cuddled-lists",
                                            "markdown-in-html"])
    body = re.sub(r"(<h1>.*?</h1>)\s*<p>(.*?)</p>", r'\1\n<p class="sub">\2</p>', body, count=1, flags=re.S)
    # "| | |" key-value tables: drop the empty header row Markdown requires
    body = re.sub(r"<thead>\s*<tr>(?:\s*<th></th>)+\s*</tr>\s*</thead>\s*", "", body)
    m = re.search(r"<h1>(.*?)</h1>", body, re.S)
    title = text_of(m.group(1)) if m else rel
    out = MD_PAGE.format(title=html.escape(title), up="../" * rel.count("/"), src=src_rel, body=body.strip())
    path = os.path.join(DOCS, rel)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    old = open(path, encoding="utf-8").read() if os.path.exists(path) else ""
    # keep the ids/scripts that process_page adds: compare after processing instead of overwriting blindly
    if old and BLOCK.sub("", re.sub(r'<h2 id="[^"]*"', "<h2", old)) == BLOCK.sub("", re.sub(r'<h2 id="[^"]*"', "<h2", out)):
        return
    with open(path, "w", encoding="utf-8") as f:
        f.write(out)


def process_page(rel):
    """Hand-written page -> (title, [section anchors])."""
    render_markdown(rel)
    path = os.path.join(DOCS, rel)
    src = open(path, encoding="utf-8").read()
    out = re.sub(r'<header class="top">.*?</header>\n?', "", src, flags=re.S)   # old top ribbon
    used, sections = set(), []

    def add_id(m):
        attrs, inner = m.group(1), m.group(2)
        found = re.search(r'id="([^"]+)"', attrs)
        sid = found.group(1) if found else slug(text_of(inner), used)
        used.add(sid)
        sections.append({"label": short_label(text_of(inner)), "file": rel, "id": sid})
        return m.group(0) if found else f'<h2 id="{sid}"{attrs}>{inner}</h2>'

    out = inject(H2.sub(add_id, out), rel)
    save_if_changed(path, src, out)
    title = re.search(r"<title>(.*?)</title>", out, re.S)
    return (text_of(title.group(1)) if title else rel), sections


def process_api_page(rel):
    """pdoc page -> its top-level members (classes, functions, constants) as anchors."""
    path = os.path.join(DOCS, rel)
    src = open(path, encoding="utf-8").read()
    if 'http-equiv="refresh"' in src:          # pdoc's redirect stub
        return []
    save_if_changed(path, src, inject(src, rel, pdoc=True))
    ids = re.findall(r'<section id="([^"]+)"', src)
    return [{"label": i, "file": rel, "id": i} for i in ids if "." not in i]


def api_children(rel_dir):
    """Modules and sub-packages found in docs/<rel_dir>/, recursively."""
    d = os.path.join(DOCS, rel_dir)
    if not os.path.isdir(d):
        return []
    nodes = []
    for f in sorted(os.listdir(d)):
        if not f.endswith(".html"):
            continue
        rel, name = f"{rel_dir}/{f}", f[:-5]
        kids = api_children(f"{rel_dir}/{name}") + process_api_page(rel)
        nodes.append({"label": name, "file": rel, "children": kids})
    return nodes


def pages_of(entries):
    """Entries of a "pages" list -> tree nodes (nested groups allowed)."""
    nodes, n = [], 0
    for p in entries:
        if isinstance(p, dict) and "pages" in p:
            kids, k = pages_of(p["pages"])
            node = {"label": p["title"], "children": kids}
            if "file" in p:                      # a group that is also a page (its overview)
                title, sections = process_page(p["file"])
                node["file"] = p["file"]
                node["children"] = sections + kids
                k += 1
            nodes.append(node)
            n += k
            continue
        p = {"file": p} if isinstance(p, str) else dict(p)
        title, sections = process_page(p["file"])
        nodes.append({"label": p.get("label", title), "file": p["file"], "children": sections})
        n += 1
    return nodes, n


def build():
    cfg = json.load(open(os.path.join(DOCS, "_nav.json"), encoding="utf-8"))
    tree, n_pages = [], 0
    for g in cfg["groups"]:
        if "api_index" in g:
            if not os.path.exists(os.path.join(DOCS, g["api_index"])):
                continue                       # API reference not generated yet
            process_api_page(g["api_index"])
            kids = api_children(g["api_dir"])
            tree.append({"label": g["title"], "children": [
                {"label": os.path.basename(g["api_dir"]), "file": g["api_index"], "children": kids}]})
            for d, _, files in os.walk(os.path.join(DOCS, os.path.dirname(g["api_index"]))):
                n_pages += sum(f.endswith(".html") for f in files)
            continue
        pages, n = pages_of(g["pages"])
        n_pages += n
        tree.append({"label": g["title"], "children": pages})
    data = {"title": cfg["title"], "home": cfg.get("home", "index.html"), "tree": tree}
    with open(os.path.join(DOCS, "nav-data.js"), "w", encoding="utf-8") as f:
        f.write("// Generated by scripts/build_docs.py from docs/_nav.json. Do not edit by hand.\n")
        f.write("window.DOCS_NAV = " + json.dumps(data, indent=1, ensure_ascii=False) + ";\n")
    print(f"docs navigation: {len(tree)} groups, {n_pages} pages -> {os.path.relpath(os.path.join(DOCS, 'nav-data.js'))}")


if __name__ == "__main__":
    if len(sys.argv) > 1:
        DOCS = os.path.abspath(sys.argv[1])
    build()

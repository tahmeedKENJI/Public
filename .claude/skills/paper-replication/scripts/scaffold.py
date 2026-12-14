#!/usr/bin/env python3
"""
Create the skeleton of a paper replication. Existing files are never overwritten.

    python scaffold.py TARGET --package PKG --title "Paper title" \
        [--layers models,estimation,optimization,simulation,plotting]

Creates (inside TARGET):
    PKG/                 __init__, __main__, cli (env/params/test/notebook/docs), config, one sub-package per layer
    tests/               one example test + pytest.ini (slow marker)
    scripts/             build_docs.py, setup_env.sh, build_notebook.py
    results/             cache/ figures/ logs/
    docs/                theme.css, style.css, sidebar.js, _nav.json, index + guide pages + one page per layer
    requirements.txt, .gitignore, README.md
and builds the docs navigation once.
"""
import argparse
import json
import os
import shutil
import subprocess
import sys

SKILL = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ASSETS = os.path.join(SKILL, "assets")

GUIDES = [
    ("architecture", "Architecture & design philosophy", "Why the files are where they are."),
    ("execution-flow", "Execution flow", "Where it starts, and how one figure is computed down to one call."),
    ("reading-guide", "Reading guide", "How to read the paper and the code together."),
    ("cli", "Setup & command line", "Create the environment, then run the replication one step at a time."),
    ("tools", "Tools used", "What each tool does here and why it was picked."),
    ("assumptions", "Assumptions & deviations", "Everything that is not a direct transcription of the paper."),
    ("results", "Results vs the paper", "Every figure, compared claim by claim."),
]


def write(path, text, created):
    if os.path.exists(path):
        return
    os.makedirs(os.path.dirname(path) or ".", exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        f.write(text)
    created.append(path)


def page(title, sub, up):
    t = open(os.path.join(ASSETS, "docs", "page_template.html"), encoding="utf-8").read()
    return t.replace("{{TITLE}}", title).replace("{{SUB}}", sub).replace("{{UP}}", up)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("target")
    ap.add_argument("--package", required=True, help="Python package name, e.g. isac_uav")
    ap.add_argument("--title", required=True, help="paper title")
    ap.add_argument("--layers", default="models,estimation,optimization,simulation,plotting")
    a = ap.parse_args()
    T, P = os.path.abspath(a.target), a.package
    layers = [x.strip() for x in a.layers.split(",") if x.strip()]
    created = []
    J = lambda *p: os.path.join(T, *p)

    # ---------------------------------------------------------------- package
    write(J(P, "__init__.py"), f'"""\nReplication of "{a.title}".\n\nSub-packages (one per layer of the paper):\n\n'
          + "".join(f"* `{P}.{l}`  TODO: paper section and what it holds\n" for l in layers)
          + f'\nRun `python -m {P} --help` for the command line; open docs/index.html for the guide.\n"""\n', created)
    write(J(P, "__main__.py"), f'"""Allows `python -m {P} <command>`; see {P}/cli.py."""\nfrom .cli import main\n\nmain()\n', created)
    write(J(P, "config.py"), '''"""
Every parameter of the paper in one frozen dataclass. Tag each field with its source:
    [Table N] / [Sec. X]   taken from the paper
    [ASSUMED]              not given in the paper; say why in docs/guide/assumptions.html
    [IMPLEMENTATION]       solver or numerical setting
"""
from dataclasses import dataclass, replace


@dataclass(frozen=True)
class SimConfig:
    # example fields: replace with the paper's
    example_power_dbm: float = 30.0   # [Table I] TODO
    example_assumed: int = 256        # [ASSUMED] TODO: why

    # ------------------------------------------------------------------ derived
    @property
    def example_power_w(self):
        return 10 ** ((self.example_power_dbm - 30) / 10)

    def with_(self, **kw):
        return replace(self, **kw)
''', created)
    for l in layers:
        write(J(P, l, "__init__.py"), f'"""{l}: TODO paper section and contents."""\n', created)
    write(J(P, "cli.py"), CLI.replace("{{PKG}}", P), created)

    # ---------------------------------------------------------------- tests, scripts, results
    write(J("tests", "test_building_blocks.py"), f'''"""One test per checkable claim about an equation (run: python -m pytest tests)."""
from {P}.config import SimConfig


def test_config_is_frozen_and_copyable():
    cfg = SimConfig()
    assert cfg.with_(example_assumed=1).example_assumed == 1
''', created)
    write(J("pytest.ini"), "[pytest]\nmarkers =\n    slow: long-running (deselect with -m \"not slow\")\n", created)
    write(J("scripts", "build_docs.py"), open(os.path.join(ASSETS, "build_docs.py"), encoding="utf-8").read(), created)
    write(J("scripts", "setup_env.sh"),
          open(os.path.join(ASSETS, "setup_env.sh"), encoding="utf-8").read().replace("{{PKG}}", P), created)
    write(J("scripts", "build_notebook.py"), NOTEBOOK.replace("{{PKG}}", P).replace("{{TITLE}}", a.title), created)
    for d in ("cache", "figures", "logs"):
        write(J("results", d, ".gitkeep"), "", created)
    write(J("requirements.txt"), "# Pin these to the versions you tested (pip freeze | grep -i <name>).\n"
          "numpy\nscipy\nmatplotlib\ncvxpy\nnbformat\nnbconvert\nipykernel\npytest\npdoc\nmarkdown2\n", created)
    write(J(".gitignore"), "__pycache__/\n*.pyc\n.pytest_cache/\n.ipynb_checkpoints/\n.venv/\n", created)
    write(J("README.md"), f"# Replication: {a.title}\n\nOpen `docs/index.html`. Setup: `bash scripts/setup_env.sh`. "
          f"Command line: `python -m {P} --help`. Notebook: `replication.ipynb` (generate with "
          f"`python scripts/build_notebook.py`).\n", created)

    # ---------------------------------------------------------------- docs
    for f in ("theme.css", "style.css", "sidebar.js"):
        write(J("docs", f), open(os.path.join(ASSETS, "docs", f), encoding="utf-8").read(), created)
    write(J("docs", "index.html"), page(a.title, "A replication written from the paper's text alone.", ""), created)
    for slug, title, sub in GUIDES:
        write(J("docs", "guide", slug + ".html"), page(title, sub, "../"), created)
    write(J("docs", "modules", "config.html"), page("config.py: parameters", "Every number and its source.", "../"), created)
    for l in layers:
        write(J("docs", "modules", l + ".html"), page(f"{l}/", "TODO: paper section and what it holds.", "../"), created)
    write(J("docs", "_src", "guide", "using-the-docs.md"),
          "# How to use these docs\n\nA map of the documentation and the shortest route for each goal.\n\n"
          "## The map\n\nTODO\n\n## Routes by goal\n\nTODO\n\n## Getting around\n\nTODO\n", created)
    write(J("docs", "_src", "files", "index.md"),
          "# File-by-file walkthrough\n\nOne page per source file; use them when a piece of code is unclear.\n\n"
          "## How each page is organised\n\nTODO (copy assets/docs/file_page_template.md for each file)\n", created)
    nav = {"title": a.title if len(a.title) < 40 else a.title[:37] + "...", "groups": [
        {"title": "Overview", "pages": [{"file": "index.html", "label": "Home"},
                                        {"file": "guide/using-the-docs.html", "label": "How to use these docs"}]},
        {"title": "Guides", "pages": [f"guide/{s}.html" for s, _, _ in GUIDES]},
        {"title": "Packages", "pages": ["modules/config.html"] + [f"modules/{l}.html" for l in layers]},
        {"title": "Files", "pages": [{"file": "files/index.html", "label": "How these pages work"}]},
        {"title": "API reference", "api_index": f"api/{P}.html", "api_dir": f"api/{P}"}]}
    write(J("docs", "_nav.json"), json.dumps(nav, indent=2) + "\n", created)
    subprocess.run([sys.executable, J("scripts", "build_docs.py"), J("docs")], check=True)

    print(f"created {len(created)} files under {T}")
    for c in created:
        print("  " + os.path.relpath(c, T))


CLI = '''"""
Command line:  python -m {{PKG}} <command>

Add one command per step of the paper (one equation group, one algorithm, one time step), each
printing its intermediate values with equation numbers. Keep env/params/test/notebook/docs.
"""
import argparse
import os
import subprocess
import sys

ROOT = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))


def cmd_env(args):
    import importlib.metadata as md
    import platform
    print(f"python {platform.python_version()}")
    for pkg in ("numpy", "scipy", "matplotlib", "cvxpy", "pytest", "pdoc"):
        try:
            print(f"  {pkg:11s} {md.version(pkg)}")
        except md.PackageNotFoundError:
            print(f"  {pkg:11s} not installed")


def cmd_params(args):
    from dataclasses import asdict
    from .config import SimConfig
    src = open(os.path.join(ROOT, "{{PKG}}", "config.py")).read().splitlines()
    for k, v in asdict(SimConfig()).items():
        line = next((l for l in src if l.strip().startswith(k + ":")), "")
        tag = line.split("#", 1)[1].strip() if "#" in line else ""
        print(f"  {k:24s} {str(v):24s} {tag}")


def cmd_test(args):
    sys.exit(subprocess.call([sys.executable, "-m", "pytest", "tests", "-q"], cwd=ROOT))


def cmd_notebook(args):
    sys.exit(subprocess.call([sys.executable, "-m", "jupyter", "nbconvert", "--to", "notebook", "--execute",
                              "--inplace", "replication.ipynb"], cwd=ROOT))


def cmd_docs(args):
    out = os.path.join(ROOT, "docs", "api")
    rc = subprocess.call([sys.executable, "-m", "pdoc", "{{PKG}}", "-o", out, "--docformat", "google",
                          "--no-search"], cwd=ROOT)
    if rc == 0:
        for d, _, files in os.walk(out):
            for f in files:
                if f.endswith(".html"):
                    p = os.path.join(d, f)
                    s = open(p, encoding="utf-8").read()
                    if ROOT in s:
                        open(p, "w", encoding="utf-8").write(s.replace(ROOT, "&lt;repository root&gt;"))
        subprocess.call([sys.executable, os.path.join(ROOT, "scripts", "build_docs.py")], cwd=ROOT)
    sys.exit(rc)


def main(argv=None):
    p = argparse.ArgumentParser(prog="python -m {{PKG}}", description=__doc__,
                                formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = p.add_subparsers(dest="cmd", required=True)
    for name, fn, h in [("env", cmd_env, "tool versions"), ("params", cmd_params, "parameters and sources"),
                        ("test", cmd_test, "unit tests"), ("notebook", cmd_notebook, "execute the notebook"),
                        ("docs", cmd_docs, "API reference + docs sidebar")]:
        sub.add_parser(name, help=h).set_defaults(fn=fn)
    args = p.parse_args(argv)
    args.fn(args)
'''

NOTEBOOK = '''"""Regenerates replication.ipynb from the cells below (run from the repository root)."""
import nbformat as nbf

nb = nbf.v4.new_notebook()
cells = []
md = lambda s: cells.append(nbf.v4.new_markdown_cell(s.strip()))
code = lambda s: cells.append(nbf.v4.new_code_cell(s.strip()))

md("""
# Replication: {{TITLE}}

Building blocks first (one section per layer of the paper), then every figure.
""")
code("""
from {{PKG}}.config import SimConfig
cfg = SimConfig()
cfg
""")

nb["cells"] = cells
nbf.write(nb, "replication.ipynb")
print("wrote replication.ipynb")
'''

if __name__ == "__main__":
    main()

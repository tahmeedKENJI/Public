---
name: paper-replication
description: Replicate a research paper (usually a PDF) in Python from its text alone, and package the result so a learner can understand the paper bottom-up from the code. Produces a layered package that mirrors the paper's sections, a top-level notebook, a granular CLI (one command per step), tests per equation, cached experiments for every figure, and hierarchical HTML docs with a sidebar and themes. Use this skill whenever the user wants to replicate, reproduce, re-implement or "turn into code" a paper, its equations, algorithms or figures, or says they want to learn a paper by implementing it, even if they don't use the word "replicate". Also use it when they ask to document or explain such a replication, or to set one up for another paper the way a previous one was done.
---

# Paper replication for bottom-up learning

The person asking is usually a researcher who has read the paper for an overview and wants to
**lose their fear of the implementation**. The deliverable is not just numbers that match: it is a
codebase they can read side by side with the paper, run one step at a time, and trust because every
deviation is written down. Optimise for *legibility and honesty* first, speed second, matching the
paper's figures third.

## Before writing code

1. **Agree on git etiquette.** Work on a dedicated branch named after the project (for example
   `<paper_short_name>_1`). Commit freely. Push only once the user has said pushing to that branch is fine.
   Never merge to the default branch, and never touch other branches. Those decisions belong to the user
   and their collaborators. If the repository already holds unrelated work, keep the replication on its
   own branch with the project at the branch root, so the two never mix.
2. **Read the whole paper and build an inventory** (keep it as `docs/` material later):
   * the parameter table and every number in the simulation section;
   * every numbered equation, grouped by section;
   * every algorithm (inputs, loop, stopping rule);
   * every figure: what is on its axes, which schemes or curves, how many Monte-Carlo runs, and the
     claim it supports;
   * everything the paper leaves unspecified ("as small as possible", "some users", "randomly").
     Each of these becomes an `[ASSUMED]` value.
3. **Map the paper onto layers.** Most systems papers have the same layers. Rename them to fit the paper:

   | Layer | Typical folder | Holds |
   |---|---|---|
   | parameters | `config.py` | a frozen dataclass; every field tagged `[Table N]`, `[Sec. X]`, `[ASSUMED]` or `[IMPLEMENTATION]` |
   | physics / model | `models/` | pure functions for the system model equations |
   | knowledge / estimation | e.g. `tracking/`, `estimation/` | what the system believes, and how sure it is |
   | decisions | `optimization/` | one file per algorithm or sub-problem |
   | protocol + experiments | `simulation/` | the time loop, and one `run_figN` per figure |
   | presentation | `plotting/` | one function per figure |

   Dependencies point one way: notebook/CLI → experiments → protocol → decisions/knowledge → models →
   config. This is what lets each layer be tested and run alone.

Run `python <skill>/scripts/scaffold.py <target> --package <pkg> --title "<paper title>" --layers models,estimation,optimization,simulation,plotting`
to create the skeleton (folders, config stub, CLI stub, docs with sidebar, requirements, setup script).
It never overwrites existing files.

## Implementing (bottom-up)

Work layer by layer, from parameters to figures. Finish and test each layer before moving on. Read
`references/conventions.md` before writing the first module: it holds the coding conventions and the
lessons that saved the most time (solver choice, caching, exact reformulations, keeping predicted and
true quantities apart).

The short version:
* **One equation, one function**, with `# eq. (N)` on the line that computes it.
* **Every number lives in `config.py`**, tagged with its source. Calibrate at most one assumed value
  against one figure, and say which.
* **Typos get fixed, never silently.** Log each one (printed form, used form, why) for the
  assumptions page.
* **Tests state claims about equations.** For example "(6) equals a Kronecker product", "path loss
  at 1 m equals Table III", "a static user predicted by (11) moves in a straight line". Mark slow ones.
* **Expensive experiments are cached** (`results/cache/<name>.pkl`, named after their Monte-Carlo
  settings) and parallelised. Long runs go to a background script that logs to `results/logs/`.
  If you reduce Monte-Carlo counts, record paper vs actual in a compute-budget table.
* **Never tune to match a figure** beyond the one declared calibration. A mismatch, explained,
  teaches more than a fudge.

## Making it explorable

1. **Notebook** (`replication.ipynb` at the top). Generate it from `scripts/build_notebook.py`
   (cells as strings), so it diffs cleanly. Order it as building blocks first (one cell per layer,
   small and printable), then every figure. Execute it headless (`jupyter nbconvert --execute`) to prove
   it runs top to bottom.
2. **CLI** (`python -m <pkg> <command>`): one subcommand per step of the paper, each printing its
   intermediate values with equation numbers. Typical commands:
   * per-equation steps: `params`, `steering`/`channel`, `sensing`/`measure`, `track`/`estimate`,
     `beam`/`solve`, `slot`/`step`;
   * per-figure steps: `experiment figN [--force --workers]`, `figure figN` (redraw from cache);
   * housekeeping: `env`, `test`, `notebook`, `docs`.

   Every command must be runnable in isolation with sensible defaults (the paper's own scenario
   where possible).
3. **Environment:** a pinned `requirements.txt` (pin to the versions actually tested) and
   `scripts/setup_env.sh` (create a venv, install, register a Jupyter kernel, print versions, run the
   fast tests). Run the script once on a fresh venv before calling it done.

## Documentation (hierarchical HTML)

Read `references/docs-pages.md` for what each page must contain. Structure:

```
docs/index.html                overview: the paper in ~5 sentences, cards to the guides, quick start, file tree
docs/guide/*.html              architecture & design philosophy · execution flow · reading guide ·
                               setup & CLI · tools · assumptions & deviations · results vs paper
docs/guide/using-the-docs.html how to use the docs: a map, and the shortest route for each goal
docs/modules/<layer>.html      one per package: equation -> function tables, data shapes, "try it" commands
docs/files/**.html             one per source file, function by function (written in Markdown, see below)
docs/api/                      generated by pdoc from docstrings (cannot drift from the code)
```

The **Files** pages are where a reader goes when a piece of code is unclear. Write them in Markdown at
`docs/_src/files/<path>.md`, starting from `assets/docs/file_page_template.md`. Each page has:

* "At a glance": paper section, depends on, used by, links;
* "The idea in plain words": the theory, for a reader who is new to it;
* one section per function: what it does, inputs and outputs with shapes, the key lines, what to watch out for;
* "Try it" and the tests that cover the file.

`build_docs.py` converts the Markdown (markdown2, installed with pdoc), so the pages are quick to write
and easy to diff. **Run every "Try it" snippet** (statement by statement, as a REPL would) and quote
the printed values: a snippet that fails or prints something else destroys trust in the page. As the
tree grows, the docs-reading guide keeps it navigable. Give it routes by goal (big picture, paper
section in code, confusing code, a concept, running, a result that disagrees, extending), and a table
of where each concept is explained.

The README's run section should take the reader through the commands step by step:

* what each command does and which equations it covers;
* a real excerpt of its output, and how to read it;
* its options and run time;
* a "something went wrong" table.

The scaffold copies `assets/docs/` into place:
* `theme.css` holds the themes (System, Light, Dark, Sepia), the fonts, the text sizes and the sidebar.
  It is loaded by every page, the pdoc API pages included, and maps pdoc's colours onto the theme.
* `style.css` styles the content of hand-written pages.
* `sidebar.js` builds the collapsible tree (group → page → section; API: package → module → member),
  puts theme/font/size under an "Appearance" dropdown, and highlights the section being read.
  The look must follow the reader to every page, new tab and bookmark, also from `file://` where
  browsers often keep storage per file. So it travels in every internal link (`?look=theme.font.size`)
  as well as in localStorage. The panel's state (shown or hidden, which branches are open, its scroll
  position) travels the same way (`?nav=...`), so it looks the same on every page; the new page's branch
  is opened in addition. The panel can be hidden with « or the `\` key and brought back with ☰.
* `_nav.json` lists the pages.
* `page_template.html` is the starting point for new pages.

Give every sub-package `__init__.py` a docstring (its paper section and a list of its modules).
Otherwise its API page is empty.

After adding or renaming pages, list them in `_nav.json`, then run:

```
python scripts/build_docs.py
```

It adds section anchors, injects the shared files into every page (API pages included) and regenerates `nav-data.js`. Wire it into the CLI's `docs` command after pdoc.
Check with a link and anchor checker. With Playwright, also check every page (API included) for the Home link and real content, follow a link in a fresh browser context to confirm the look carries over, and screenshot one page per theme.

Write the docs from the code, not from memory. Before stating a number, a run time or a behaviour,
grep or run the code that produces it. Several first-draft claims are wrong in every project.

## Results and honesty

The results page compares the paper and the replication **claim by claim**:
* the figure itself;
* what the paper says;
* what we got;
* a verdict (matches / matches qualitatively / not reproduced);
* the most likely reason for any gap, pointing at a specific assumption or equation.

Also list the things to suspect first when numbers disagree. This page is what makes collaboration
and credit attribution possible.

## Handing over

End with a plain-language explanation for the user:
* the design philosophy;
* where execution starts (notebook / CLI → `run_experiment` → the protocol's `step()`);
* the two-pass way to read the paper:
  1. top-down, about an hour, skipping derivations: what is decided, with what knowledge, and why it is hard;
  2. bottom-up, side by side with the code, using the reading-order table: paper section, file, CLI command, what to convince yourself of.

Point them at the assumptions page first, since that is where their review adds the most value.

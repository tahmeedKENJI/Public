# `scripts/` and `replication.ipynb`

The helper scripts: set up the environment, fill the cache, build the notebook, build the docs.

## At a glance

| Script | Run it when | Takes |
|---|---|---|
| `setup_env.sh` | once, on a new machine | ~30 s |
| `precompute.py` | you want every figure recomputed unattended | hours |
| `build_notebook.py` | you changed the notebook's cells | seconds |
| `build_docs.py` | you added or renamed a docs page, or edited a Markdown source | seconds |

All of them are run from the repository root (the folder with `README.md`).

## `setup_env.sh`

```
bash scripts/setup_env.sh                    # or: PYTHON=python3.13 bash scripts/setup_env.sh
```

1. creates `.venv/` (a private Python environment, so nothing is installed system-wide);
2. installs the pinned versions in `requirements.txt`;
3. registers a Jupyter kernel named "Python (isac-uav)", so the notebook can use this environment;
4. prints the tool versions (`python -m isac_uav env`) and runs the tests.

Afterwards, in every new shell: `source .venv/bin/activate`.

## `precompute.py`

Runs `experiments.run_experiment` for every figure, in the order of `experiments.EXPERIMENTS`, or only
for the names you pass. It prints how long each one took.

```
python scripts/precompute.py                       # everything (about 6 hours on 4 cores)
python scripts/precompute.py fig7 fig8             # only these
PRECOMPUTE_WORKERS=2 python scripts/precompute.py  # use 2 processes
nohup python scripts/precompute.py > results/logs/run.log 2>&1 &    # in the background, logged
```

**Watch out.** It skips experiments that are already cached. Delete the `.pkl` file, or use
`python -m isac_uav experiment <name> --force`, to recompute one.

## `build_notebook.py` and `replication.ipynb`

A notebook is a large JSON file whose diffs are unreadable. So its cells live in this script as plain
strings (`md(...)` for text, `code(...)` for code), and the script writes `replication.ipynb`.

```
python scripts/build_notebook.py      # regenerate (outputs are empty)
python -m isac_uav notebook           # execute it top to bottom, saving the outputs
```

**Watch out.** If you edit `replication.ipynb` directly in Jupyter and then run `build_notebook.py`,
your edits are overwritten. Choose one way of editing and stick with it.

The notebook's sections:

1. simulation parameters;
2. the system model in a few lines (steering vector, channel, sensing);
3. tracking and beam coverage (Figs. 7 and 9);
4. one slot of the full network, step by step;
5. the Section V figures, with the compute budget;
6. what to take away.

## `build_docs.py`

Builds the navigation of these docs:

* converts `docs/_src/**.md` (like the page you are reading) to HTML;
* gives every section heading an anchor;
* injects the shared theme and sidebar files into every page, the pdoc API pages included;
* writes `docs/nav-data.js`, the tree the panel draws, from `docs/_nav.json`.

```
python scripts/build_docs.py          # also run by: python -m isac_uav docs
```

To add a page: write `docs/_src/<path>.md` (or an HTML page), list `<path>.html` in `docs/_nav.json`,
then run the script. It is safe to run any number of times.

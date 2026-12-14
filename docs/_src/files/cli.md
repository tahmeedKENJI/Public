# `isac_uav/cli.py` and `isac_uav/__main__.py`

The command line: `python -m isac_uav <command>` runs one step of the paper and prints what it computes.

## At a glance

| | |
|---|---|
| **Paper** | every part; each command names its equations |
| **Depends on** | the whole package, imported inside each command so start-up stays fast |
| **Used by** | you, from a shell; `scripts/setup_env.sh` calls `env` |
| **Overview page** | [Setup & command line](../guide/cli.html) (full command reference) · [API](../api/isac_uav/cli.html) |

## How `python -m isac_uav` works

`python -m <package>` runs the package's `__main__.py`. Here that file contains just
`from .cli import main; main()`. `main` builds an `argparse` parser with one sub-command per step; each
sub-command is bound to a function `cmd_<name>(args)`.

To add a command: write `cmd_mything(args)`, then register it in `build_parser()` with `add(...)` and
its options.

## Shared helpers

| Helper | Does |
|---|---|
| `_cfg(args)` | `SimConfig()`, with `--array N` (N×N UPA) and `--kmax` applied if given |
| `_h(title)` | prints a `=== title` section header |
| `ROOT` | the repository root, used to find `config.py`, `tests/`, the notebook and `docs/` |

## The commands and the functions behind them

| Command | Function | What it calls |
|---|---|---|
| `env` | `cmd_env` | `importlib.metadata.version` for each tool; `cvxpy.installed_solvers()` |
| `params` | `cmd_params` | reads the tags (`[Table III]`, ...) straight from the comments in `config.py`, including a block comment above a group of fields |
| `steering` | `cmd_steering` | `UPA.steering`, `UPA.gain` at 0–20° pointing error |
| `sensing` | `cmd_sensing` | `relative_spherical` → `reflection_coeff` → `snr0_*` → `snr1` → `measurement_covariance` → `ellipse_params`, for an omni and a directional echo |
| `track` | `cmd_track` | `fig7_scenario` + `Simulator.step` per slot, printing the tracker state |
| `coverage` | `cmd_coverage` | `coverage_points` for a circular uncertainty of `--sigma` degrees |
| `beam` | `cmd_beam` via `_demo_uav` | builds one UAV with 3 users and their coverage sets, then `sca_irm`; compares with zero-forcing |
| `load` | `cmd_load` | `initial_preference` (static UAVs), then `coalition_game` with all six |
| `plan` | `cmd_plan` | `initial_preference`, then `plan_targets` for the mobile UAVs |
| `slot` | `cmd_slot` | `Simulator.step` on the full network, with a process pool |
| `experiment` | `cmd_experiment` | `experiments.run_experiment` (cache-aware) |
| `figure` | `cmd_figure` | `experiments.plot_experiment` (cache only) |
| `test`, `notebook`, `docs` | `cmd_test`, `cmd_notebook`, `cmd_docs` | pytest; `jupyter nbconvert --execute`; pdoc, then `scripts/build_docs.py` |

**Watch out.**

* `figure` needs the cache. If a figure was never computed, it raises "no cached data … run the
  experiment first".
* `experiment --force` recomputes, which can take hours (see the compute budget on the
  [results page](../guide/results.html)).

## Try it

```
python -m isac_uav --help
python -m isac_uav beam --help
```

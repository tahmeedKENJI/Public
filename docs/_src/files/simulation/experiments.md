# `isac_uav/simulation/experiments.py`

One function per figure of Sec. V, an on-disk cache, and the two entry points that the CLI, the
notebook and `precompute.py` share.

## At a glance

| | |
|---|---|
| **Paper** | Sec. V: the settings of Figs. 3–9 |
| **Depends on** | `simulation/o2d.py`, `simulation/parallel.py`; `plotting/figures.py` (in `plot_experiment`) |
| **Used by** | the CLI (`experiment`, `figure`, `track`), `scripts/precompute.py`, the notebook |
| **Overview page** | [simulation](../../modules/simulation.html) · [results](../../guide/results.html) · [API](../../api/isac_uav/simulation/experiments.html) |

## The idea in plain words

Each figure of the paper is one experiment: a scenario (users, UAVs, array), a list of schemes to
compare, and a number of slots and repetitions. Some take hours, so every result is saved to
`results/cache/<name>.pkl` the first time and simply loaded afterwards. Drawing a figure never
recomputes anything.

## The schemes of Section V

| Name in code | Load | Direction planning | Used in |
|---|---|---|---|
| `DYNAMIC_NO_DP` | coalition game | off | Figs. 4, 5 |
| `FIXED_NO_DP` | nearest UAV | off | Figs. 4, 5 |
| `FEEDBACK_NO_DP` | nearest UAV, feedback benchmark | off | Figs. 4, 5, 7, 8 |
| `PROPOSED_DP` | coalition game | on | Figs. 3, 6, 8 |
| `PROPOSED_NO_DP` | coalition game | off | Fig. 6 |

## Cache: `cached(name, fn, force=False)`, `is_cached(name)`

`cached` returns the pickled result if `results/cache/name.pkl` exists. Otherwise it calls `fn()`, saves
the result and returns it. `force=True` recomputes.

**Watch out.** The cache doesn't know if you changed the code or the config. After changing either,
recompute with `force=True` (CLI: `--force`) or delete the file.

## `single_run(job)`

One complete simulation from a dict (`cfg`, `scheme`, `users`, `seed`, `n_slots`, and optionally
`keep_all`, `executor`, `progress`, `prior_users`). It returns the log, trimmed to the keys the figures
need unless `keep_all`. Taking one dict makes it usable with `run_many`.

## One function per figure

| Function | Figure | Setting |
|---|---|---|
| `fig7_scenario(cfg)` | 7, 9 | one static UAV at the origin, one user at (45, 45√3) moving at 30 m/s toward 45°. That user sits at θ = 138°, φ = 60°, as in Fig. 9 |
| `run_fig7_fig9(cfg, n_slots=5)` | 7, 9 | proposed vs feedback-based on that scenario, with beams and predictions recorded |
| `run_fig3(cfg)` | 3 | 16 static users, proposed with DP, 20 slots |
| `run_fig4_fig5(cfg, user_counts, n_mc, slot=5)` | 4, 5 | for each `FIG4_CURVES` entry × user count × Monte-Carlo drop: a 5-slot run, keeping the user rates at slot 5. The same drop for every curve |
| `run_fig6(cfg, n_slots=100)` | 6 | 16 moving users, with vs without DP |
| `run_fig8(cfg, n_slots=10)` | 8 | `FIG8_CURVES`: 8×8, 6×6, 4×4 proposed and 6×6 feedback, same users, run in parallel |

`FIG4_CURVES` and `FIG8_CURVES` are lists of (legend label, scheme, K<sub>max</sub> or array size).

## Compute budget: `FIG4_N_MC`, `FIG5_N_MC`, `FIG6_SLOTS`

The number of Monte-Carlo drops for Figs. 4 and 5, and the length of Fig. 6. They are part of the cache
file name (e.g. `fig4_mc1.pkl`), so raising them creates new files instead of overwriting the old ones.

## Entry points: `run_experiment(name, cfg, workers, force)`, `plot_experiment(name, cfg)`, `cache_name(name)`

* `run_experiment("fig6", cfg)` picks the right function, creates a process pool where useful, and goes
  through the cache.
* `plot_experiment("fig6", cfg)` loads the cache and calls the matching `plotting.figures` function.
  For Fig. 5 it also pools in the 16-user drop of Fig. 4, which gives more samples.
* `EXPERIMENTS` is the order `precompute.py` runs them in (Fig. 9 comes with Fig. 7).

## Try it

```
python -m isac_uav experiment fig7       # ~1 min, or instant if cached
python -m isac_uav figure fig7 fig9      # redraw from cache
```

```
from isac_uav.config import SimConfig
from isac_uav.simulation import experiments as X
r = X.run_experiment("fig7", SimConfig())        # loads the cache
r["proposed"]["Sigma_rad"][2]                    # covariance used for the beam in slot 2
```

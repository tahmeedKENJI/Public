# Coding conventions and hard-won lessons

## Contents
1. Parameters and provenance
2. Equations in code
3. Known vs true quantities
4. Deviations: typos, reformulations, interpretations
5. Tests
6. Convex optimisation (CVXPY)
7. Expensive experiments: caching, parallelism, background runs
8. Figures
9. Module docstrings

## 1. Parameters and provenance
* One frozen `@dataclass` (`SimConfig`) in `config.py`. A trailing comment tags each field:
  `# [Table III] max transmit power`, `# [Sec. V]`, `# [ASSUMED] calibrated to Fig. 7a`,
  `# [IMPLEMENTATION] solver tolerance`. A block comment above a group of fields can carry the tag
  for all of them.
* Store values in the paper's units (dBm, GHz, degrees), and expose SI versions as properties
  (`P_tmax` in W, `noise` in W, `wavelength`).
* Use `cfg.with_(**changes)` (`dataclasses.replace`) for variants, e.g. a different array size.
  Functions receive `cfg`; nothing reads a global. This keeps parallel runs independent.
* Provide `python -m <pkg> params`, which prints every field with its tag (parse the comments).

## 2. Equations in code
* One public function per equation or tightly coupled group, named after the concept
  (`directional_sinr`, `crlb_angles`). Put `# eq. (N)` on the computing line.
* Vectorise over angles and users where natural, but keep the formula recognisable. Prefer clear to clever.
* State conventions in the module docstring (angle reference axes, element ordering, units).
  Many bugs in systems papers are convention bugs: e.g. elevation measured from +z puts ground users
  at θ > 90°.
* Write down the dimension of every symbol. Hidden outer products (W = wwᴴ) are the most common
  source of confusion.

## 3. Known vs true quantities
Decisions must use only what the system *knows* (predicted channels, estimates). Performance is
*scored* on the *true* quantities. Keep both explicit: for example `preds[k]` vs
`_true_relative(u, k)`. Mixing them up silently inflates results, and the gap between them is often
the point of the paper.

## 4. Deviations
Keep a running list while coding; it becomes the assumptions page:
* **Typos:** printed form, form used, and the reason (e.g. a penalty sign that would push away from
  the goal the text describes, or Vᵀ where Vᴴ is meant for complex matrices).
* **Exact reformulations** for speed: same feasible set and same optimum. Each one gets a test showing
  equality on random inputs.
* **Interpretations** of protocol text that has more than one reading.
* **Assumed values**, with a "sensitivity" column (low / medium / high).

## 5. Tests
`tests/test_building_blocks.py` holds one test per claim, named after the claim
(`test_path_loss_matches_table_iii`). Mark slow ones with `@pytest.mark.slow` and register the marker
in `pytest.ini`. When a tolerance has to be loosened, write a comment explaining the physics (e.g.
Euler drift of a first-order evolution model).

## 6. Convex optimisation (CVXPY)
* Write the problem as printed. Build it **once** with `cp.Parameter`s for whatever changes between
  iterations (SCA linearisation coefficients, slack levels), then re-solve with `warm_start=True`.
* Choose the solver by timing it on one realistic instance. Interior-point solvers (Clarabel) are
  accurate but can be 5–10× slower on large PSD cones than SCS. With SCS, set iteration thresholds
  (e.g. SCA ε) above its ~1e-2 relative noise floor, or loops never stop.
* Clip round-off negative eigenvalues (`_psd`) before reusing a solution as a warm start or as a
  `nonneg` parameter.
* Look for exact structure that shrinks the problem: Toeplitz/lag structure of array quadratic forms,
  a basis change that makes an LMI a block constraint, or a matrix that is a scalar times a known
  matrix. Document each one and test it.
* A "smallest feasible slack" rule ("as small as possible while solvable") is a ladder of values
  tried in order. Think about whether the smallest value has a degenerate solution (e.g. a flat
  beam), and exclude it if so, with a note.
* Record diagnostics in an `info` dict: iterations, times, which slack was used, whether a
  constraint was dropped, rank-one ratio.

## 7. Expensive experiments
* `experiments.py` has one `run_figN(cfg, ...)` per figure, returning plain dicts/arrays. It also
  provides:
  * `cached(name, fn, force)`, which pickles results to `results/cache/name.pkl`;
  * `run_experiment(name, cfg)` and `plot_experiment(name, cfg)`, which the CLI, the notebook and
    `scripts/precompute.py` all share.
* Put Monte-Carlo sizes in module constants (`FIG4_N_MC`), and include them in the cache name so that
  raising them never overwrites old results.
* Parallelise independent work with `ProcessPoolExecutor` (solvers hold the GIL). Good candidates are
  per-agent sub-problems the paper says are solved in parallel, and independent Monte-Carlo drops.
  Use the same random drop for every compared scheme (common random numbers).
* Long jobs go in the background with `nohup ... > results/logs/x.log`; print a line when each
  figure is done, with its time. Measure, don't guess, the run times you put in the docs. If runs
  overlapped, say so.

## 8. Figures
* One function per figure in `plotting/figures.py`. It takes cached data, saves a PNG to
  `results/figures/`, and returns the figure.
* Use a colour-vision-safe palette **and** distinct markers or line styles, so curves survive
  greyscale. Move the legend outside the plot when curves overlap. Label axes as in the paper.

## 9. Module docstrings
Each module opens with:
* the paper section and equations it covers;
* the notation;
* the deviations specific to it.

pdoc turns these into the API reference, so they double as documentation. The package `__init__.py`
docstring lists the sub-packages with their paper sections.

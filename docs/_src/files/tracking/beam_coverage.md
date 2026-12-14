# `isac_uav/tracking/beam_coverage.py`

From "how unsure is the prediction" to "which directions must the beam cover".

## At a glance

| | |
|---|---|
| **Paper** | Sec. II-B-4 and II-C-3: eqs. (35)–(36); the coverage set O<sub>u,k</sub> of constraint (45h), Sec. III |
| **Depends on** | NumPy, `scipy.stats.chi2` |
| **Used by** | `simulation/o2d.py` (`_beam_job`), `plotting/figures.py` (Fig. 7), the CLI, tests |
| **Overview page** | [tracking](../../modules/tracking.html) · [API](../../api/isac_uav/tracking/beam_coverage.html) |

## The idea in plain words

The tracker predicts a direction (θ, φ), but with an error Ψ = (Δθ, Δφ) that is roughly Gaussian with
covariance Σ (2×2). The question is: **where could the user really be, with 99 % probability?**

For a 2-D Gaussian, the answer is an **ellipse** around the prediction:

* its axes point along the eigenvectors of Σ;
* its semi-axis lengths are √(κ λ<sub>i</sub>), where λ<sub>i</sub> are the eigenvalues and
  κ = χ²<sub>2</sub>(0.99) = 9.21, the 99 % point of a chi-square distribution with 2 degrees of freedom.

This is where the paper's "2√(9.21 λ<sub>i</sub>)" (full axis lengths) comes from.

The beam then has to be **good enough everywhere inside the ellipse**, not just at the centre. To make
that a finite list of constraints, the ellipse is filled with a grid of directions every 0.5°. That
grid is the **coverage set O<sub>u,k</sub>**.

* Sharp tracking gives a small ellipse, a handful of points and a narrow beam.
* Poor tracking gives a big ellipse, hundreds of points and a wide (weaker) beam.

## `chi2_quantile(confidence)`

κ = `chi2.ppf(confidence, df=2)`: 9.21 for 0.99, 5.99 for 0.95, 4.61 for 0.90.

## `ellipse_params(Sigma, confidence=0.99)`

**What it does.** Returns the semi-axes (major first) and the tilt angle of the major axis.

```
lam, vec = eigh(Sigma)               # eigen-decomposition, ascending
sort descending
semi_axes = sqrt(k * lam)
tilt      = arctan2(vec[1,0], vec[0,0])
```

The numbers quoted for Fig. 7 (0.116 → 0.032 → 0.017 → 0.013 rad) are the major semi-axes from this function.

## `ellipse_curve(Sigma, confidence=0.99, n=200)`

**What it does.** Points on the ellipse boundary, for plotting. It maps a unit circle through the
Cholesky factor L of Σ (L L<sup>T</sup> = Σ) and scales by √κ.

## `coverage_points(theta_c, phi_c, Sigma, confidence=0.99, res_deg=0.5, max_points=700)`

**What it does.** Returns two arrays (θ, φ): the grid directions inside the ellipse, centred on the
prediction (θ<sub>c</sub>, φ<sub>c</sub>). The centre itself is always included.

**How.**

1. Take the box that encloses the ellipse: half-widths √(κ Σ<sub>11</sub>) and √(κ Σ<sub>22</sub>).
2. If the box's grid would have more than `max_points` points inside the ellipse, coarsen the spacing
   by ×1.25 until it doesn't (an `[ASSUMED]` cap that keeps the optimisation problem a reasonable size).
3. Keep a grid offset δ only if δ<sup>T</sup> Σ<sup>−1</sup> δ ≤ κ, i.e. it lies inside the ellipse.

**Watch out.** The grid is in (θ, φ) space, as in the paper, not on the sphere. Near the horizon
(θ ≈ 90°) or straight down (θ ≈ 180°) a degree of φ covers very different distances on the ground.

## Try it

```
python -m isac_uav coverage --sigma 0.3     # a well-tracked user: a few points
python -m isac_uav coverage --sigma 3       # a poorly tracked user: hundreds
```

```
from isac_uav.tracking.beam_coverage import ellipse_params, coverage_points
import numpy as np
S = np.diag([np.deg2rad(1.0), np.deg2rad(0.5)])**2
ellipse_params(S)                            # semi-axes (rad) and tilt
t, p = coverage_points(np.deg2rad(138), np.deg2rad(60), S); len(t)
```

## Tests and related pages

* `test_chi2_constant`: κ(0.99) = 9.21.
* `test_coverage_points_inside_ellipse_and_include_centre`.
* Next: [sca_irm.py](../optimization/sca_irm.html), where each point becomes one constraint.

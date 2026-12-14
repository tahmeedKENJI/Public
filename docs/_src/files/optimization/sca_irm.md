# `isac_uav/optimization/sca_irm.py`

Algorithm 1: designing one UAV's beams. This is the hardest file in the project, so it is broken into
small steps below.

## At a glance

| | |
|---|---|
| **Paper** | Sec. III (problem 45/46), Sec. IV-A, Algorithm 1, eqs. (43)–(55), Appendix |
| **Depends on** | NumPy, CVXPY (with the SCS solver) |
| **Used by** | `simulation/o2d.py`: one call per UAV per directional slot, in parallel; the CLI `beam` command; the slow test |
| **Overview page** | [optimization](../../modules/optimization.html) · [API](../../api/isac_uav/optimization/sca_irm.html) |

## The idea in plain words

**The goal.** A UAV serving K users picks K beams w<sub>1</sub>…w<sub>K</sub> (36 complex weights each) to
**maximise the sum of the users' rates**, subject to:

* total power ≤ P<sub>Tmax</sub> = 1 W (45a);
* every user gets at least Γ = 1 bps/Hz (45d);
* **beam coverage** (45h): the gain anywhere in each user's 99 % ellipse may be at most
  B·tr(W) below the gain at the predicted centre.

**Why it is hard.** The rate log₂(1 + SINR) has the other users' beams in the denominator, so it is
**non-convex**: there can be many local optima, and no solver guarantees the best one. The paper's
recipe is a standard two-stage trick.

**Step 0, lift.** Replace each vector w<sub>k</sub> by the matrix W<sub>k</sub> = w<sub>k</sub>w<sub>k</sub><sup>H</sup>
(36×36, positive semidefinite, rank one). Every power is now *linear* in W: |h<sup>H</sup>w|² = tr(H W)
with H = hh<sup>H</sup>. The only remaining difficulties are the log of a ratio and "rank one".

**Stage 1, SCA (successive convex approximation).** The rate is log(total) − log(interference + 1).
The first term is concave (fine to maximise). The second is replaced by its tangent line at the
current guess. A tangent lies above a concave function, so subtracting it gives a **lower bound** on
the rate, and that bound is convex to maximise. Solve, move the guess to the solution, and repeat a few
times. The rank-one requirement is dropped in this stage (the "semidefinite relaxation").

**Stage 2, IRM (iterative rank minimisation).** If a W<sub>k</sub> came out with more than one
significant eigenvalue, it is not a single beam. IRM pushes it back to rank one by penalising all
eigenvalues except the largest, more strongly each round.

**Last step, extract.** w<sub>k</sub> = √λ<sub>max</sub> × the top eigenvector of W<sub>k</sub>.

## Notation in the code

| Code | Paper | Meaning |
|---|---|---|
| `H[k]` | H<sub>k</sub> = ĥ<sub>k</sub>ĥ<sub>k</sub><sup>H</sup>/σ² | predicted channel of user k, noise-normalised (so the noise power is 1) |
| `W[i]` | W<sub>i</sub> | beam matrix of user i (a CVXPY variable) |
| `T[k][i]` | tr(H<sub>k</sub>W<sub>i</sub>) | power of beam i received by user k |
| `s[k]`, `c[k]` | slope and constant of the tangent in (49); X<sub>k</sub> of (50) = s<sub>k</sub>H<sub>k</sub> | linearisation coefficients |
| `B` | B<sub>k</sub> | allowed gain drop inside the ellipse (relative to tr W) |
| `job` | — | everything the function needs, in one dict that can be sent to another process |

## Helpers: `_tr`, `_solve`, `_ok`, `_psd`

| Helper | Does |
|---|---|
| `_tr(Hk, W)` | tr(H<sub>k</sub>W) written so CVXPY sees a linear, real expression |
| `_solve(prob, cfg)` | calls SCS with tolerance 1e-4 and warm start; returns the status, or "solver_error" |
| `_ok(status)` | "optimal" or "optimal_inaccurate" both count as solved (SCS often reports the latter) |
| `_psd(W)` | makes a solver output exactly Hermitian and clips tiny negative eigenvalues (round-off) to 0 |

**Watch out.** Without `_psd`, a warm start can contain eigenvalues like −1e-9 and later fail CVXPY's
"must be non-negative" check. That was a real bug during development.

## `_linearisation(H, W_list)`: eq. (49)

**What it does.** For the current point W<sup>(l)</sup>, computes for each user k:

```
interf_k = sum_{i != k} tr(H_k W_i)
s_k = log2(e) / (interf_k + 1)                  # slope of log2(x + 1) at interf_k
c_k = log2(interf_k + 1) - s_k * interf_k       # so that s_k * interf + c_k is the tangent
```

The linearised rate is then log<sub>2</sub>(Σ<sub>i</sub> T<sub>ki</sub> + 1) − s<sub>k</sub>·interference<sub>k</sub> − c<sub>k</sub>.

## `_coverage_constraints(lag_map, cov, W, B, trW)`: constraint (45h)

**What it does.** For every direction o in the coverage set:
a<sup>H</sup>(o) W a(o) + B tr(W) ≥ a<sup>H</sup>(centre) W a(centre).

**How.** It uses the exact lag-sum identity from [antenna.py](../models/antenna.html). A small auxiliary
variable holds the 121 lag sums of W, and each constraint is a 121-term dot product. The constraint
set is identical to the direct one, just smaller for the solver.

## `sca_irm(job)`: the main function, step by step

**In.** `job` dict: `H` (list of K matrices), `coverage` (per user: lag phasors and steering vectors of
the grid and of the centre), `lag_op`, `P_max`, `gamma`, `B_values` (absolute), `steer` (steering
vectors toward the predictions), optional `W_init` (previous slot's matrices), `cfg` (solver settings).

**Out.** `{"w": (K, M) beams, "W_sca": ..., "W_irm": ..., "info": diagnostics}`.

### 1. Starting point (Alg. 1, line 1)

The previous slot's matrices if the same users are served (warm start), otherwise equal-power steering
beams: W<sub>k</sub> = (P/K) a<sub>k</sub>a<sub>k</sub><sup>H</sup> / M.

### 2. Build problem (51) once

```
W     = [cp.Variable((M, M), hermitian=True) for each user]
s, c  = cp.Parameter(K), cp.Parameter(K)     # change every SCA iteration
B, G  = cp.Parameter(), cp.Parameter()       # change while searching for the smallest feasible B
R_k   = log(sum_i T_ki + 1)/log 2 - s_k * interf_k - c_k              # eq. (49)
maximise sum_k R_k  subject to
    sum_k tr(W_k) <= P_max            (45a)
    W_k >> 0                          (45b)  positive semidefinite
    R_k >= Gamma                      (45d)
    coverage constraints              (45h)
```

**Why parameters?** Building a CVXPY problem is slow, but changing a parameter's value is free. The
problem is built once and re-solved many times.

### 3. SCA loop (Alg. 1, lines 2–5)

* **First iteration:** find the smallest feasible B by walking up the ladder 0.02, 0.05, …, 1 × M<sub>t</sub>
  ("as small as possible while solvable"). If no B works with Γ = 1, retry with Γ = 0 and set
  `info["qos_dropped"] = True`.
* **Each iteration:** set s, c from the current point, solve, project the result with `_psd`, then
  measure the relative change ‖W<sup>(l)</sup> − W<sup>(l−1)</sup>‖ / ‖W<sup>(l−1)</sup>‖.
* **Stop** when that change is below ε<sub>1</sub> = 2e-2 or after l<sub>max</sub> = 3 iterations. In
  practice it stops after 2.

**Watch out.** ε<sub>1</sub> sits above SCS's own noise (about 1e-2). A smaller threshold would never be
reached, because the solver's answer jitters by that much.

### 4. IRM per user (Alg. 1, lines 6–11): `_irm_single_user`

* **Skip** the user if its SCA matrix is already rank one (second eigenvalue / trace < ε<sub>2</sub>).
  This is the usual case: `info["irm_skipped"]`.
* **Otherwise** solve (54) up to q<sub>max</sub> = 5 times. The other users' matrices stay fixed, the
  total power of this user stays fixed, and an extra variable r with the constraint
  r·I − V<sup>H</sup>M<sub>c</sub>V ⪰ 0 bounds all non-dominant eigenvalues by r. The objective subtracts
  w<sup>q</sup>·r/tr, so r is pushed toward 0 harder every round.
* **Speed trick (exact).** The code optimises Y = U<sup>H</sup>M<sub>c</sub>U, where U is the eigenbasis
  of the previous iterate. Then V<sup>H</sup>M<sub>c</sub>V is just the top-left block of Y, and the
  matrix constraint becomes simple. `_coverage_constraints_rotated` rewrites (45h) in the same basis.

**Watch out: typos fixed here.**

* The paper's (54) prints "+ w<sup>q</sup> r" in a maximisation, which would *reward* a large r. We use
  "− w<sup>q</sup> r", which is what the text describes.
* V<sup>T</sup> becomes V<sup>H</sup>, because the matrices are complex.

### 5. Extract the beams

```
lam, vec = eigh(M_k)
w_k = sqrt(lam[-1]) * vec[:, -1]          # top eigenvalue, top eigenvector
info["rank1_ratio"] = lam[-2] / trace     # 0 means exactly rank one
```

## The `info` dictionary

| Key | Meaning |
|---|---|
| `sca_iters`, `t_sca` | SCA iterations and seconds |
| `B` | the B that was used (absolute; divide by M for the multiple of M<sub>t</sub>) |
| `qos_dropped` | True if Γ had to be dropped to find any feasible solution |
| `irm_iters`, `irm_skipped`, `t_irm` | per user: IRM rounds, whether IRM was skipped; seconds |
| `rank1_ratio` | per user: λ<sub>2</sub>/tr(W); ≈ 0 means a clean single beam |
| `failed` | present if no B was feasible even without QoS (the initial beams are kept) |

## Try it

```
python -m isac_uav beam               # 3 users, small ellipses: prints every quantity above (~15 s)
python -m isac_uav beam --sigma 2     # larger uncertainty: larger B, lower rates
```

## Tests and related pages

* `test_sca_irm_returns_rank_one_feasible_beams` (marked slow): the power budget holds, and the beams
  are rank one.
* [Execution flow](../../guide/execution-flow.html#inside-one-sca-irm-job-call) shows where this sits in a slot.
* [Assumptions](../../guide/assumptions.html) explains the B ladder, the thresholds and the typo fixes.

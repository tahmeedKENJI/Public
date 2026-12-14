# Replication — Beamforming-Based Achievable Rate Maximization in ISAC System for Multi-UAV Networking

S. Zhou, L. Xiang, K. Yang, K.-K. Wong, D. O. Wu, *IEEE Trans. Wireless Commun.*, vol. 25, 2026
(DOI 10.1109/TWC.2026.3736689).

A from-the-paper ("semi-blind") Python replication: no code from the authors was used; everything is
built from the equations and the text of the paper.

## Layout

```
<repository root>/
├── replication.ipynb          <- START HERE: runs every experiment and shows the figures
├── docs/index.html            <- documentation (HTML, hierarchical)
├── requirements.txt           pinned dependencies
├── isac_uav/                  <- the paper, as a Python package
│   ├── __main__.py, cli.py    command line: python -m isac_uav <command>
│   ├── config.py              every parameter, tagged [Table III] / [Sec. V] / [ASSUMED]
│   ├── models/                Sec. II-A/B: what the physics is
│   │   ├── antenna.py           UPA steering vector, eq. (6)
│   │   ├── geometry.py          (theta, phi, d) <-> Cartesian, Fig. 2
│   │   ├── channel.py           channel (4)/(43), path loss (5), SINR (8)/(9), rate (10)/(44)
│   │   └── sensing.py           echo SNR (15)/(17), CRLBs (19)-(24), noisy measurements (13)/(14)
│   ├── tracking/              Sec. II-B/C: what the UAV knows about each user
│   │   ├── evolution.py         evolution models (11)/(37), measurement models (13)-(14)/(38)
│   │   ├── ekf.py               initialisation (25)-(26) + EKF (29)-(34) + hand-over between UAVs
│   │   └── beam_coverage.py     confidence ellipse (35)-(36), (40)-(42) -> coverage set O_{u,k}
│   ├── optimization/          Sec. III-IV: what the network decides
│   │   ├── sca_irm.py           Algorithm 1, problems (46)-(55)
│   │   ├── coalition.py         Algorithm 2, eqs. (56)-(57), initial preference
│   │   └── direction.py         Fermat-point direction planning of mobile UAVs
│   ├── simulation/            how it all runs over time
│   │   ├── network.py           UAV positions / motion history
│   │   ├── o2d.py               the omni-to-directional frame structure, slot by slot
│   │   ├── experiments.py       one function per figure of Sec. V (+ on-disk cache)
│   │   └── parallel.py          UAVs (or Monte-Carlo runs) in parallel processes
│   └── plotting/figures.py    one function per figure of Sec. V
├── scripts/
│   ├── setup_env.sh           create .venv, install requirements, run tests
│   ├── precompute.py          fill results/cache from the command line (long)
│   └── build_notebook.py      regenerates replication.ipynb
├── tests/                     one test per claim about an equation (python -m pytest tests)
└── results/
    ├── cache/                 pickled experiment outputs (the notebook loads these)
    ├── figures/               the replicated figures (PNG)
    └── logs/                  precompute logs
```

## Documentation

Open **`docs/index.html`** in a browser. It is a hierarchy of HTML pages:

* **Overview** (`docs/index.html`).
* **Guides**: architecture and design philosophy, execution flow, reading guide, setup and CLI,
  tools, assumptions and deviations, results.
* **Per-package pages**: map every equation to the function that implements it.
* **API reference** (`docs/api/`): generated from the docstrings.

## Setting up

```bash
cd <repository root>   # where this README is
```

```bash
bash scripts/setup_env.sh
```

```bash
source .venv/bin/activate
```

`setup_env.sh` creates `.venv/`, installs the pinned `requirements.txt` (Python 3.13), registers a Jupyter
kernel `isac-uav`, prints the tool versions and runs the tests.

## Running it

Everything is reachable from one command, `python -m isac_uav <command>`, one step of the paper at a time:

```bash
python -m isac_uav params            # every parameter and its source
```

```bash
python -m isac_uav sensing           # eqs. (15)-(24)
```

```bash
python -m isac_uav track             # EKF on the Fig. 7 user
```

```bash
python -m isac_uav beam              # Algorithm 1 for one UAV
```

```bash
python -m isac_uav load              # Algorithm 2
```

```bash
python -m isac_uav slot --slots 3    # the full O2D protocol, slot by slot
```

```bash
python -m isac_uav figure fig7       # redraw a figure from the cache
```

`python -m isac_uav --help` lists all commands; `docs/guide/cli.html` explains each one.
To fill the whole cache (hours):

```bash
python scripts/precompute.py
```

Then open `replication.ipynb`. With the cache in place the notebook runs in about a minute;
without it, every heavy cell computes its experiment (hours in total; see "Compute budget").

## How each part of the paper maps to code

| Paper | Code | Notes |
|---|---|---|
| eq. (1) load matrix P_n | `assign` array, `coalition.to_matrix` | `assign[k] = u` or -1 |
| eq. (4), (43) channel | `channel.los_channel` | true angles -> (4), predicted -> (43) |
| eq. (5) | `channel.path_loss_db` | gives 61.94 dB at 1 m, 30 GHz = Table III |
| eq. (6) | `antenna.UPA.steering` | test checks it equals the Kronecker product |
| eq. (8) | `channel.omni_sinr` | alpha_0^2 read as alpha |
| eq. (9)-(10) | `channel.directional_sinr`, `rate` | interference only within a UAV (FDMA) |
| eq. (11) | `evolution.StaticUAVModel.g` | verified against straight-line motion |
| eq. (12)-(17) | `sensing.snr0_*`, `snr1` | |
| eq. (18)-(22) | `sensing.crlb_angles` | linearised conversion of spatial frequencies |
| eq. (23)-(24) | `sensing.crlb_delay`, `crlb_doppler` | |
| eq. (25)-(26) | `UserTracker.update` (1st/2nd measurement) | |
| eq. (27)-(34) | `UserTracker.predict_to`, `update` | Jacobians by central differences |
| eq. (35)-(36) | `StaticUAVModel.angle_cov`, `beam_coverage.ellipse_params` | chi2(0.99, 2) = 9.21 |
| eq. (37)-(38) | `evolution.MobileUAVModel` | |
| eq. (39)-(42) | `MobileUAVModel.angle_cov` | |
| problem (45) | split into the three steps of Sec. IV | |
| eq. (47)-(51) SCA | `sca_irm.sca_irm` (SCA loop) | X_k^(l) of (50) is H_k times a scalar |
| eq. (52)-(55) IRM | `sca_irm._irm_single_user` | |
| Algorithm 1 | `sca_irm.sca_irm` | |
| eq. (56)-(57), Algorithm 2 | `coalition.coalition_game` | |
| Sec. IV-C | `direction.plan_targets`, `fermat_point` | Nelder-Mead = MATLAB fminsearch |
| O2D protocol (Sec. II-A) | `o2d.Simulator.step` | |

## Assumptions (things the paper does not specify)

All are in `isac_uav/config.py`, tagged `[ASSUMED]`.

| Parameter | Value | Why |
|---|---|---|
| N_sam (eq. 19) | 256 | Calibrated: makes the 99 % ellipse after the first omni slot ≈ 0.1 rad for the Fig. 7 geometry, as in Fig. 7(a). Nothing else was tuned to match a figure. |
| f_s (eq. 24) | 500 MHz | Nyquist rate for the stated 500 MHz bandwidth |
| Γ_{u,k} (45d) | 1 bps/Hz | Mild QoS floor. If a UAV's problem is infeasible with it, QoS is dropped for that UAV and that is logged. |
| B_k (45h) | smallest feasible of 0.02, 0.05, 0.1, 0.2, 0.5, 1 (× Mt) | The paper's rule is "as small as possible while solvable". B = 0 is excluded on purpose: it is always solvable (W ∝ I is flat) but forces the predicted direction to be a gain *minimum*. That costs about 6 dB even for sub-degree ellipses, which contradicts Fig. 9(b). |
| ε₁, l_max (SCA) | 2e-2 (relative), 3 | SCS's solution noise floor is about 1e-2; SCA converges in 2 iterations in practice |
| ε₂, q_max, w (IRM) | 5e-3 on r/tr(W), 5, 10 | r is normalised by tr(W) so the threshold is scale-free |
| ε₃ (Alg. 2) | 1e-3 bps/Hz | |
| User speed | uniform 5-30 m/s, random heading | Sec. V-B: "randomly assigned a speed and direction" |
| Users with vague prior info in slot 1 | 50 % | Sec. II-A says "some users" |
| Speed initialisation at slot 2 | from Doppler (radial velocity) | (26) only gives the direction |
| EKF initial σ_v | 5 m/s | |
| Measurement-std floors | 1 mm (range), 1 mm/s (radial velocity) | The CRLBs (23)-(24) come out at ~1e-5 m, which makes the EKF numerically stiff |
| Feedback-based benchmark [27] | fixed (nearest-UAV) load, 1/10 sensing SNR, rate × 0.9, same beam optimiser | Built from the paper's description in Sec. V-A and V-C |

## Deviations from the printed equations

These are corrections of apparent typos or exact reformulations. None of them changes the model.

1. **(54) sign of the penalty.** The paper prints `max ... + w^q r`. Maximising +r would push the
   matrix *away* from rank one; IRM needs `- w^q r` (the text says r → 0). We use the minus sign.
2. **(54e) V^T → V^H.** The matrices are complex, so the Hermitian transpose is the correct operation.
3. **(55) linearisation point.** The paper linearises at W^(l*-1); we use the final SCA iterate W^(l*).
   The two differ by less than the SCA stopping threshold ε₁.
4. **Exact reformulations for speed** (the same feasible set and the same optimum, verified in tests):
   * The coverage constraint a^H(o) W a(o) is written over the (2Mx-1)(2My-1) "lag sums" of W
     (aᴴWa depends only on index differences for a UPA).
   * In IRM, M_c = U Y Uᴴ with U the eigenbasis of the previous iterate, so V^H M_c V is just a block of Y.
   * X_k^(l) in (50) equals H_k times a scalar, so it is passed to the solver as a scalar.
5. **Units.** The EKF carries delay and Doppler as range (cτ/2) and radial velocity (λμ/2), a fixed
   rescaling. The Doppler model of (14)/(38) (user velocity only) is used for both truth and filter.
6. **Solver.** CVXPY + SCS (tolerance 1e-4) instead of CVX/MATLAB.

## Interpretation choices in the protocol

* The first slot of every frame is omnidirectional: the load matrix is rebuilt with the
  nearest-UAV preference rule, loaded users communicate via (8), and all users within the 100 m
  (horizontal) radius are sensed. The coalition game then runs in every directional slot.
* Mobile UAVs join from slot 2 of the first frame, as the paper states.
* Users not served by any UAV are still tracked: in directional slots, by the side-lobe echo of
  their nearest UAV (eq. 15 sums over all beams of the UAV).
* "Slot n" in Figs. 7 and 9 means "the prediction built from sensing up to slot n", i.e. the
  covariance used for the beam of slot n+1.
* The fixed-load and feedback-based schemes re-apply the nearest-UAV rule every slot, so users found
  after slot 1 can still be served; they never run the coalition game.

## Compute budget

The paper does not report run times. Here, one directional slot of the 6-UAV network with 6×6 arrays
takes 0.5-2 min on 4 cores; 8×8 arrays are about 4× slower. Generating every committed figure took
about 6 hours of wall time on 4 cores (Fig. 4 alone took 4.9 h). Monte-Carlo counts are therefore reduced:

| Figure | Paper | Here |
|---|---|---|
| Fig. 4 | not stated | 1 user drop per point (7 user counts x 5 schemes = 35 runs) |
| Fig. 5 | 200 Monte-Carlo runs | 5 drops x 16 users = 80 user samples per curve |
| Fig. 6 | 100 slots | 100 slots, 1 drop |
| Fig. 8 | 10 slots | 10 slots, 1 drop |

To use more, change `FIG4_N_MC` / `FIG5_N_MC` / `FIG6_SLOTS` in `isac_uav/simulation/experiments.py`
(the CLI, `scripts/precompute.py` and the notebook all read them there) and rerun; the cache file names
include these numbers, so old results are not overwritten.

## Results: paper vs replication

Figures are in `results/figures/`. "Matches" means the qualitative claim of the paper holds and the
numbers are in the same range; a replication from the text alone should not be expected to land on
the authors' exact curves.

| Figure | Paper says | Replication | Verdict |
|---|---|---|---|
| Fig. 7(a) | 99 % ellipse ≈ 0.1 rad after slot 1, shrinks; within 1° by n = 4 | 0.116 → 0.032 → 0.017 → 0.013 rad (0.77°) | matches (slot 1 calibrated via N_sam; slots 2-4 are predictions) |
| Fig. 7(b) | ellipse grows with confidence level | 90 % < 95 % < 99 % | matches (follows from chi-square) |
| Fig. 7(c) | feedback-based ellipses ≈ 9× larger | axes ≈ 3.2× larger, area ≈ 10× | matches |
| Fig. 9 | slot-1 beam wide (−9.77 dB at user), slot-3 beam sharp (−0.13 dB) | −3.8 dB vs −0.01 dB | matches qualitatively; the widening is weaker, and it depends on the unspecified B_k |
| Fig. 8 | 8×8 ≈ 117, 6×6 ≈ 99, 4×4 ≈ 70, feedback 6×6 ≈ 70 bps/Hz; plateau after slot 4 | 112-116, ≈ 99, 75-78, ≈ 50 | matches for the proposed scheme; the benchmark is lower than in the paper (see below) |
| Fig. 6 | frame-periodic dips; DP better than no DP; w/o DP connects all users one frame later | dips at every omni slot, plateau ≈ 100; but DP vs no DP within ±4 bps/Hz | shape matches; the DP advantage is **not** reproduced (see below) |
| Fig. 4 | rate grows with users; dynamic K_max=8 > 4 > fixed K_max=4 > feedback; K_max=2 saturates | dynamic K_max=4 ≈ 8 > fixed ≈ K_max=2 > feedback; dynamic grows from ≈ 85 to ≈ 110 | ordering of the schemes matches except K_max = 8 vs 4 (see below); 1 drop per point, so curves are noisy |
| Fig. 5 | lower K_max → more users at zero rate, K_max=2 has ≈ half above 7; fixed load has more extremely-high-rate users; feedback worst | K_max=2: 34 % at zero, 59 % above 7; K_max=4/8 concentrated in 5-7; fixed load has the most users above 8; feedback worst | matches (80 user samples per curve vs the paper's 200 x 16) |
| Fig. 3 | initial load leaves users out; load optimisation brings them in; DP balances further | 8 unconnected in slot 1 → 0 in slot 2 → balanced loads by slot 20 | matches qualitatively |

### Where and why the replication differs

* **K_max = 8 vs 4 (Fig. 4).** In the paper K_max = 8 is clearly the best curve. Here it coincides with
  K_max = 4: with at most 18 users on 6 UAVs, the coalition game never finds it worth putting more than
  4 users on one UAV, so the extra capacity is never used. The paper's gap suggests its game (or its
  user drops) concentrates load more than ours does.
* **Fig. 4 noise.** Each point is a single user drop (the paper does not say how many it averages), and
  one 5-slot run costs 15-30 core-minutes, so the fixed-load curve in particular jumps around.

* **Omni-slot rate (Figs. 6, 8).** The dips at the start of each frame reach ≈ 10 bps/Hz here, against
  ≈ 35 in the paper's Fig. 6. Eq. (8) as printed is interference-limited (SINR ≤ 1/(K_u − 1) for every
  user of a UAV with K_u loaded users), so with 16 users it cannot reach 35. Fig. 8 of the paper
  starts at ≈ 5-7 bps/Hz in slot 1, which agrees with ours.
* **Feedback-based benchmark (Fig. 8).** Ours gives ≈ 0.5× the proposed scheme (paper ≈ 0.7×). The
  number of users served is the same; the per-user rate is lower (3.5 vs 6.6 bps/Hz) because 10× worse
  sensing makes the coverage ellipses ≈ 3× wider, and constraint (45h) then forces wider, weaker beams.
  The paper does not describe the benchmark's beamformer; we reuse the proposed one, which is the most
  literal reading of "the combined effects of larger sensing error, lack of load optimization, and
  higher communication overhead".
* **Direction planning (Fig. 6) and the mobile UAVs' range of motion (Fig. 3).** At the Table III
  values (30 m/s, ΔT = 0.01 s) a mobile UAV moves 0.3 m per slot: 6 m in two frames and 30 m in the
  whole 100-slot run. The paper's Fig. 3(c) shows UAV 5 ≈ 40 m inward after two frames, which those
  values cannot produce. In our drop the coalition game connects every user by frame 2 even without DP,
  because the mobile UAVs' 100 m radius from their start points already reaches the overflow users. So
  DP can only add the gain of moving ≈ 30 m closer. UAV 5's own rate does rise (12.2 vs 11.0 bps/Hz), but
  the network total is within run-to-run noise.

## Reusing this approach for another paper

`.claude/skills/paper-replication/` is a Claude skill that captures how this replication was built:
* the workflow, from paper inventory to layers, tests, cache, notebook, CLI, docs and results;
* the conventions (`references/`);
* the docs theme and sidebar (`assets/`);
* a scaffold script that creates the skeleton of a new replication:

```bash
python .claude/skills/paper-replication/scripts/scaffold.py ../my_next_paper --package my_pkg --title "Paper title"
```

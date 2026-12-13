# Replication — Beamforming-Based Achievable Rate Maximization in ISAC System for Multi-UAV Networking

S. Zhou, L. Xiang, K. Yang, K.-K. Wong, D. O. Wu, *IEEE Trans. Wireless Commun.*, vol. 25, 2026
(DOI 10.1109/TWC.2026.3736689).

A from-the-paper ("semi-blind") Python replication: no code from the authors was used; everything is
built from the equations and the text of the paper.

## Layout

```
isac_multi_uav/
├── replication.ipynb          <- START HERE: runs every experiment and shows the figures
├── isac_uav/                  <- the paper, as a Python package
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
│   ├── precompute.py          fill results/cache from the command line (long)
│   └── build_notebook.py      regenerates replication.ipynb
├── tests/                     one test per claim about an equation (python -m pytest tests)
└── results/
    ├── cache/                 pickled experiment outputs (the notebook loads these)
    ├── figures/               the replicated figures (PNG)
    └── logs/                  precompute logs
```

## Running it

```bash
pip install numpy scipy cvxpy matplotlib nbformat pytest
```

```bash
cd isac_multi_uav && python -m pytest tests
```

```bash
cd isac_multi_uav && python scripts/precompute.py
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
takes 0.5-2 min on 4 cores; 8×8 arrays are about 4× slower. Monte-Carlo counts are therefore reduced:
see `scripts/precompute.py` and the "Results" section for the values used for the committed figures.

## Results

See the bottom of this file (filled in after the experiments finished).

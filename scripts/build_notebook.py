"""Regenerates replication.ipynb (run from the repository root: python scripts/build_notebook.py)."""
import os

import nbformat as nbf

ROOT = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
cells = []


def md(s):
    cells.append(nbf.v4.new_markdown_cell(s.strip("\n")))


def code(s):
    cells.append(nbf.v4.new_code_cell(s.strip("\n")))


md(r"""
# Replication: *Beamforming-Based Achievable Rate Maximization in ISAC System for Multi-UAV Networking*
Zhou, Xiang, Yang, Wong, Wu — IEEE Trans. Wireless Commun., vol. 25, 2026.

This notebook is the **execution layer**: it runs the experiments and shows the figures.
Everything difficult lives in the `isac_uav/` package, organised the way the paper is:

| Paper | What it is | Code |
|---|---|---|
| Sec. II-A, eqs. (4)-(10), (43)-(44) | channel, SINR, achievable rate | `isac_uav/models/channel.py` |
| eq. (6) | UPA steering vector | `isac_uav/models/antenna.py` |
| Sec. II-B-2, eqs. (12)-(24) | echo SNR, CRLBs, noisy measurements | `isac_uav/models/sensing.py` |
| eqs. (11), (37), (38) | evolution / measurement models | `isac_uav/tracking/evolution.py` |
| eqs. (25)-(34) | initialisation + Extended Kalman Filter | `isac_uav/tracking/ekf.py` |
| eqs. (35)-(36), (39)-(42) | confidence ellipse → beam coverage set | `isac_uav/tracking/beam_coverage.py` |
| Sec. IV-A, Alg. 1, eqs. (46)-(55) | SCA-IRM beam optimisation | `isac_uav/optimization/sca_irm.py` |
| Sec. IV-B, Alg. 2, eqs. (56)-(57) | coalition-game load optimisation | `isac_uav/optimization/coalition.py` |
| Sec. IV-C | Fermat-point direction planning | `isac_uav/optimization/direction.py` |
| Sec. II-A (O2D protocol) | slot-by-slot simulator tying it all together | `isac_uav/simulation/o2d.py` |
| Sec. V | one function per figure | `isac_uav/simulation/experiments.py`, `isac_uav/plotting/figures.py` |

Every parameter is in `isac_uav/config.py`, tagged with where it comes from. Values the paper does
not give are tagged `[ASSUMED]`; the README explains each one.

**Running cost.** The paper solves its convex problems with CVX (MATLAB); we use CVXPY + SCS. One
slot of the full 6-UAV network takes ~0.5-2 min on 4 cores, so the heavy experiments are cached
in `results/cache/`. `scripts/precompute.py` fills the cache from the command line; the cells below
call the same functions and just load the cache when it exists.
""")

code(r"""
%matplotlib inline
import numpy as np
import matplotlib.pyplot as plt

from isac_uav.config import SimConfig
from isac_uav.models.antenna import UPA
from isac_uav.models.geometry import relative_spherical
from isac_uav.models import sensing as S
from isac_uav.simulation import experiments as X
from isac_uav.simulation.parallel import make_pool, n_cpus
from isac_uav.plotting import figures as F

cfg = SimConfig()
FORCE = False   # True = ignore the cache and recompute (slow!)
print(f"{n_cpus()} CPU cores available")
""")

md(r"""
## 1. Simulation parameters (Table III and Section V)
""")

code(r"""
from dataclasses import asdict
for k, v in asdict(cfg).items():
    print(f"{k:22s} {v}")
print(f"\nderived: wavelength = {cfg.wavelength*1e3:.0f} mm, P_Tmax = {cfg.P_tmax:.2f} W, "
      f"noise = {cfg.noise:.2e} W, Mt = {cfg.M}")
""")

md(r"""
## 2. The system model in a few lines

A user seen from a UAV is described by elevation θ (from the +z axis, so ground users have
θ > 90°), azimuth φ and distance d (Fig. 2). The steering vector of eq. (6) turns a direction into
the 36 antenna phases. Pointing a unit-power beam `w = a(θ, φ)/√Mt` at a user gives the full array gain Mt = 36.
""")

code(r"""
upa = UPA(cfg.Mx, cfg.My)
uav = np.array([0.0, 0.0, cfg.h])
user = np.array([45.0, 45.0 * np.sqrt(3), 0.0])         # the user of Figs. 7 and 9
th, ph, d = relative_spherical(uav, user)
print(f"theta = {np.rad2deg(th):.1f} deg, phi = {np.rad2deg(ph):.1f} deg, d = {d:.1f} m")
w = upa.steering(th, ph) / np.sqrt(upa.M)               # unit-power beam
print("beam gain toward the user |a^H w|^2 =", round(upa.gain(w, th, ph), 2), "(= Mt)")
print("beam gain 5 deg off                 =", round(upa.gain(w, th + np.deg2rad(5), ph), 2))
""")

md(r"""
**Sensing accuracy (eqs. 15-24).** The echo SNR sets the Cramér-Rao bound on the angle estimates.
An omnidirectional slot spreads the power everywhere; a directional slot concentrates it, so the
angle error shrinks by about √Mt. `N_sam` is not given in the paper; it was calibrated so this first
omni slot reproduces the ~0.1 rad ellipse of Fig. 7(a).
""")

code(r"""
g = S.reflection_coeff(cfg.beta, d)
for name, snr0 in [("omni", S.snr0_omni(cfg.P_tmax, g, cfg.noise)),
                   ("directional", S.snr0_directional(upa, g, th, ph, [w * np.sqrt(cfg.P_tmax)], cfg.noise))]:
    R = S.measurement_covariance(cfg, th, ph, snr0, S.snr1(upa, snr0, th, ph, th, ph))
    print(f"{name:12s} SNR0 = {10*np.log10(snr0):6.1f} dB   std(theta) = {np.rad2deg(np.sqrt(R[0,0])):.3f} deg"
          f"   std(phi) = {np.rad2deg(np.sqrt(R[1,1])):.3f} deg")
""")

md(r"""
## 3. Tracking and beam coverage — Fig. 7 and Fig. 9  (Sec. V-C)

One static UAV at [0, 0], one user at [45, 45√3] m moving at 30 m/s toward 45°. Slot 1 is
omnidirectional; from slot 2 on, the UAV predicts the user with the EKF, turns the prediction
covariance into a 99 % confidence ellipse, and designs a beam that covers that ellipse
(constraint 45h). Better sensing → smaller ellipse → narrower beam → more gain.

*Reading the plots:* the ellipse for "slot n" is built from all sensing up to slot n and is the one
used for the beam of slot n+1. The feedback-based benchmark [27] gets 1/10 of the sensing gain.
""")

code(r"""
r79 = X.cached("fig7_fig9", lambda: X.run_fig7_fig9(cfg), force=FORCE)
F.fig7(r79); plt.show()
c79, _ = X.fig7_scenario(cfg)
_, gains = F.fig9(r79, c79); plt.show()
print("normalised gain at the user: slot-1 beam %.2f dB, slot-3 beam %.2f dB  (paper: -9.77 dB, -0.13 dB)"
      % (gains[1], gains[3]))
print("rate per slot, proposed:", np.round(r79["proposed"]["rate"], 2))
print("rate per slot, feedback:", np.round(r79["feedback-based"]["rate"], 2))
""")

md(r"""
## 4. One slot of the full network, step by step

Before the long experiments, here is what a single directional slot does, using the building
blocks directly: (1) predict users, (2) coalition game, (3) SCA-IRM per UAV, (4) compute rates on the
true channels, (5) sense and update the trackers. The `Simulator` class runs exactly this loop.
""")

code(r"""
from isac_uav.simulation.o2d import Simulator, make_users, PROPOSED
users = make_users(cfg, np.random.default_rng(7))
with make_pool() as ex:
    sim = Simulator(cfg, PROPOSED, users, seed=7, executor=ex)
    for _ in range(3):
        e = sim.step()
        loads = np.bincount(e["assign"][e["assign"] >= 0], minlength=6)
        print(f"slot {e['slot']} ({'omni' if e['omni'] else 'directional'}): total rate {e['total_rate']:6.1f} bps/Hz,"
              f" users per UAV {loads}, unconnected {np.sum(e['assign'] < 0)}")
""")

md(r"""
## 5. Section V figures

The settings below were used for the figures in `results/figures/`. The paper does not say how
many Monte-Carlo runs Fig. 4 averages, and uses 200 for Fig. 5; each run here costs minutes, so we
use fewer (raise them if you have time — the functions take `n_mc`).
""")

code(r"""
# compute budget, shared with the CLI and scripts/precompute.py (edit them in experiments.py)
FIG4_N_MC = X.FIG4_N_MC    # Monte-Carlo drops per point of Fig. 4
FIG5_N_MC = X.FIG5_N_MC    # extra 16-user drops for Fig. 5 (paper: 200); Fig. 4's 16-user drop is added
FIG6_SLOTS = X.FIG6_SLOTS  # paper: 100 slots = 10 frames
""")

md(r"""
### Fig. 3 — load change (16 static users, K_max = 4, with direction planning)
""")

code(r"""
with make_pool() as ex:
    log3 = X.cached("fig3", lambda: X.run_fig3(cfg, executor=ex), force=FORCE)
F.fig3(log3, cfg); plt.show()
for s in (1, 2, len(log3)):
    e = log3[s - 1]
    print(f"slot {s:2d}: loads {np.bincount(e['assign'][e['assign'] >= 0], minlength=6)}, "
          f"unconnected {np.sum(e['assign'] < 0)}, total rate {e['total_rate']:.1f}")
""")

md(r"""
### Fig. 4 and Fig. 5 — load optimisation (slot 5, without direction planning)
""")

code(r"""
r4 = X.cached(f"fig4_mc{FIG4_N_MC}", lambda: X.run_fig4_fig5(cfg, n_mc=FIG4_N_MC), force=FORCE)
F.fig4(r4, X.FIG4_CURVES); plt.show()

r5 = X.cached(f"fig5_mc{FIG5_N_MC}",
              lambda: X.run_fig4_fig5(cfg, user_counts=(16,), n_mc=FIG5_N_MC, seed0=5000), force=FORCE)
for label in r5:                       # pool the 16-user drops of both experiments
    r5[label][16] = r5[label][16] + r4[label][16]
F.fig5(r5, X.FIG4_CURVES); plt.show()
""")

md(r"""
### Fig. 6 — with vs without direction planning (16 moving users)
""")

code(r"""
with make_pool() as ex:
    r6 = X.cached(f"fig6_{FIG6_SLOTS}", lambda: X.run_fig6(cfg, n_slots=FIG6_SLOTS, executor=ex), force=FORCE)
F.fig6(r6); plt.show()
for name, log in r6.items():
    dir_rates = [e["total_rate"] for e in log if not e["omni"]]
    print(f"{name:20s} mean rate over directional slots {np.mean(dir_rates):6.1f}, last slot {log[-1]['total_rate']:6.1f}")
""")

md(r"""
### Fig. 8 — size of the transmit array
""")

code(r"""
r8 = X.cached("fig8", lambda: X.run_fig8(cfg), force=FORCE)
F.fig8(r8); plt.show()
for label, log in r8.items():
    print(f"{label:30s}", np.round([e["total_rate"] for e in log], 1))
""")

md(r"""
## 6. What to take away

* Every equation of Sections II-IV is a function you can call and test on its own
  (`python -m pytest tests`). The simulator is just those functions called in the order of the
  O2D protocol.
* Where the paper is silent, the gap is filled by a named, documented assumption in `config.py`.
* See `README.md` for the paper-vs-replication comparison of every figure and the list of deviations.
""")

nb = nbf.v4.new_notebook()
nb["cells"] = cells
nb["metadata"]["kernelspec"] = {"name": "python3", "display_name": "Python 3", "language": "python"}
nbf.write(nb, os.path.join(ROOT, "replication.ipynb"))
print("wrote replication.ipynb")

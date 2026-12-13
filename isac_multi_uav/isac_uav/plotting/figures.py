"""
One function per figure of Section V. Each takes the output of the matching function in
simulation/experiments.py, draws the figure in the paper's layout, and saves a PNG to
results/figures/.

Colours: a fixed categorical order validated for colour-vision deficiency; every series also
gets its own marker so identity never depends on colour alone.
"""
import os

import numpy as np
import matplotlib.pyplot as plt

from ..models.antenna import UPA
from ..tracking.beam_coverage import ellipse_curve

HERE = os.path.dirname(os.path.abspath(__file__))
FIG_DIR = os.path.normpath(os.path.join(HERE, "..", "..", "results", "figures"))

SERIES = ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac", "#008a17", "#6a4ce2", "#ec4647"]
MARKERS = ["o", "^", "s", "D", "v", "P", "X", "*"]
GREY = "#8a8a8a"

plt.rcParams.update({
    "figure.dpi": 110, "savefig.dpi": 200, "font.size": 9, "axes.grid": True,
    "grid.color": "#e4e4e4", "grid.linewidth": 0.6, "axes.edgecolor": "#9c9c9c",
    "axes.spines.top": False, "axes.spines.right": False, "lines.linewidth": 1.6,
    "legend.frameon": False,
})


def _save(fig, name):
    os.makedirs(FIG_DIR, exist_ok=True)
    fig.savefig(os.path.join(FIG_DIR, name + ".png"), bbox_inches="tight")
    return fig


# ------------------------------------------------------------------------------ Fig. 3
def fig3(log, cfg, snapshots=None):
    """Bird's-eye view: (a) initial load, (b) first load optimisation, (c) load balance."""
    snapshots = snapshots or [1, 2, log[-1]["slot"]]
    titles = ["(a) initial load", "(b) first load optimisation", "(c) load balance"]
    n_static = len(cfg.static_uav_xy)
    fig, axes = plt.subplots(1, 3, figsize=(12, 4.1), sharey=True)
    for ax, s, title in zip(axes, snapshots, titles):
        e = log[s - 1]
        U = len(e["uav_pos"])
        for u in range(U):
            ax.scatter(*e["uav_pos"][u, :2], marker="x", s=70, linewidths=2.2, color=SERIES[u],
                       label=f"{'Static' if u < n_static else 'Mobile'} UAV {u + 1}", zorder=3)
            m = e["assign"] == u
            ax.scatter(e["user_pos"][m, 0], e["user_pos"][m, 1], marker=MARKERS[u], s=26,
                       color=SERIES[u], edgecolor="white", linewidth=0.6, zorder=2,
                       label=f"Users loaded by UAV {u + 1}")
        m = e["assign"] < 0
        ax.scatter(e["user_pos"][m, 0], e["user_pos"][m, 1], marker="o", s=30, facecolor="none",
                   edgecolor=GREY, linewidth=1.4, label="Unconnected users", zorder=2)
        ax.set(xlim=(-160, 160), ylim=(-160, 160), xlabel="x (m)", aspect="equal",
               title=f"{title}  (slot {s})")
    axes[0].set_ylabel("y (m)")
    axes[-1].legend(loc="center left", bbox_to_anchor=(1.02, 0.5), fontsize=7.5)
    fig.suptitle("Fig. 3 - load change in the multi-UAV network", y=1.0)
    return _save(fig, "fig3_load_change")


# ------------------------------------------------------------------------------ Fig. 4
def fig4(res, curves):
    fig, ax = plt.subplots(figsize=(5.6, 4))
    for i, (label, _, _) in enumerate(curves):
        ns = sorted(res[label])
        y = [np.mean([r.sum() for r in res[label][n]]) for n in ns]
        ax.plot(ns, y, marker=MARKERS[i], color=SERIES[i], label=label, markersize=6)
    ax.set(xlabel="Number of users", ylabel="Total achievable rate (bps/Hz)",
           title="Fig. 4 - total achievable rate at slot 5")
    ax.legend(fontsize=8)
    return _save(fig, "fig4_rate_vs_users")


# ------------------------------------------------------------------------------ Fig. 5
def fig5(res, curves, n_users=16):
    fig, ax = plt.subplots(figsize=(5.6, 4))
    grid = np.linspace(0, 9, 400)
    for i, (label, _, _) in enumerate(curves):
        r = np.concatenate(res[label][n_users])
        ccdf = [(r > g).mean() for g in grid]
        ax.plot(grid, ccdf, color=SERIES[i], label=f"{label}  (n={len(r)} users)",
                marker=MARKERS[i], markevery=40, markersize=5)
    ax.set(xlabel=r"Achievable rate $\Gamma$ (bps/Hz)", ylabel=r"P(user achievable rate > $\Gamma$)",
           xlim=(0, 9), ylim=(0, 1.02), title="Fig. 5 - CCDF of per-user rate at slot 5")
    ax.legend(fontsize=7.5, loc="lower left")
    return _save(fig, "fig5_ccdf")


# ------------------------------------------------------------------------------ Fig. 6
def fig6(res, mobile_ids=(4, 5)):
    with_dp, without_dp = res["proposed (w/ DP)"], res["proposed (w/o DP)"]
    s = [e["slot"] for e in with_dp]
    fig, ax = plt.subplots(figsize=(7, 4))
    ax.plot(s, [e["total_rate"] for e in with_dp], color=SERIES[0], label="w/ DP (total)")
    ax.plot(s, [e["total_rate"] for e in without_dp], color=SERIES[1], label="w/o DP (total)", linestyle="--")
    for j, u in enumerate(mobile_ids):
        ax.plot(s, [e["uav_rate"][u] for e in with_dp], color=SERIES[2 + j], label=f"UAV {u + 1} w/ DP",
                linestyle=[":", "-."][j])
    ax.set(xlabel="Time slot index", ylabel="Total achievable rate (bps/Hz)", ylim=(0, None),
           title="Fig. 6 - network rate with / without direction planning (DP)")
    ax.legend(fontsize=8, loc="upper left", bbox_to_anchor=(1.01, 1.0))
    return _save(fig, "fig6_direction_planning")


# ------------------------------------------------------------------------------ Fig. 7
def fig7(res, levels=(0.90, 0.95, 0.99), slots=(1, 2, 3, 4)):
    """Slot n's ellipse = prediction covariance built from sensing up to slot n,
    i.e. the Sigma_rad used for beam design in slot n + 1."""
    fig, axes = plt.subplots(1, 3, figsize=(12.5, 4.1))

    def draw(ax, S, conf, color, label, ls="-"):
        pts = ellipse_curve(S, conf)
        ax.plot(pts[:, 0], pts[:, 1], color=color, label=label, linestyle=ls)

    prop, fb = res["proposed"]["Sigma_rad"], res["feedback-based"]["Sigma_rad"]
    for i, n in enumerate(slots):
        draw(axes[0], prop[n + 1], 0.99, SERIES[i], f"n = {n}", ["-", "--", "-.", ":"][i])
        draw(axes[2], fb[n + 1], 0.99, SERIES[i], f"n = {n}", ["-", "--", "-.", ":"][i])
    for i, c in enumerate(sorted(levels, reverse=True)):
        draw(axes[1], prop[2], c, SERIES[i], f"{int(c * 100)} %", ["-", "--", "-."][i])
    lim_a = 1.15 * np.abs(ellipse_curve(prop[2], 0.99)).max()
    lim_c = 1.15 * np.abs(ellipse_curve(fb[2], 0.99)).max()
    for ax, lim, t in zip(axes, [lim_a, lim_a, lim_c],
                          ["(a) proposed, 99 %, slots 1-4", "(b) proposed, slot 1, several levels",
                           "(c) feedback-based, 99 %, slots 1-4"]):
        ax.set(xlim=(-lim, lim), ylim=(-lim, lim), aspect="equal", title=t,
               xlabel=r"$\Delta\theta$ (rad)", ylabel=r"$\Delta\varphi$ (rad)")
        ax.legend(fontsize=8)
    fig.suptitle("Fig. 7 - confidence ellipses of the predicted angles", y=1.0)
    return _save(fig, "fig7_confidence_ellipses")


# ------------------------------------------------------------------------------ Fig. 8
def fig8(res):
    fig, ax = plt.subplots(figsize=(5.8, 4))
    for i, (label, log) in enumerate(res.items()):
        ax.plot([e["slot"] for e in log], [e["total_rate"] for e in log], marker=MARKERS[i],
                color=SERIES[i], label=label, linestyle="--" if "Feedback" in label else "-")
    ax.set(xlabel="Time slot index", ylabel="Total achievable rate (bps/Hz)", ylim=(0, None),
           title="Fig. 8 - total rate for different transmit arrays")
    ax.legend(fontsize=8, loc="lower right")
    return _save(fig, "fig8_array_size")


# ------------------------------------------------------------------------------ Fig. 9
def beampattern(w, Mx, My, el_deg, az_deg):
    """Normalised beam gain |a^H w|^2 / (Mt ||w||^2) in dB (0 dB = full array gain)."""
    upa = UPA(Mx, My)
    T, P = np.meshgrid(np.deg2rad(el_deg), np.deg2rad(az_deg), indexing="ij")
    A = upa.steering(T, P)
    g = np.abs(A.conj() @ w) ** 2 / (upa.M * np.sum(np.abs(w) ** 2))
    return 10 * np.log10(np.maximum(g, 1e-6))


def fig9(res, cfg, slots=(1, 3)):
    """Beam for the [138 deg, 60 deg] user designed from slot-1 vs slot-3 sensing."""
    el = np.linspace(90, 180, 181)
    az = np.linspace(0, 180, 361)
    fig, axes = plt.subplots(1, 2, figsize=(11, 4.2), sharey=True)
    out = {}
    for ax, n in zip(axes, slots):
        beam = res["proposed"]["beams"][n + 1]
        pred = res["proposed"]["preds"][n + 1]
        G = beampattern(beam["w"][0], cfg.Mx, cfg.My, el, az)
        im = ax.pcolormesh(az, el, G, cmap="Blues", vmin=-40, vmax=0, shading="auto")
        g_t = beampattern(beam["w"][0], cfg.Mx, cfg.My, [138.0], [60.0])[0, 0]
        out[n] = g_t
        ax.plot(60, 138, marker="x", color="#ec4647", markersize=9, mew=2)
        ax.annotate(f"user (138°, 60°)\ngain {g_t:.2f} dB", (60, 138), xytext=(85, 165), fontsize=8,
                    arrowprops=dict(arrowstyle="-", color="#555555"))
        ax.set(xlabel="Azimuth (degree)", title=f"({'ab'[slots.index(n)]}) beam designed from slot-{n} sensing")
    axes[0].set_ylabel("Elevation (degree)")
    fig.colorbar(im, ax=axes, label="Normalised beam gain (dB)", shrink=0.9)
    fig.suptitle("Fig. 9 - UPA beampattern toward the [138°, 60°] user", y=1.0)
    _save(fig, "fig9_beampattern")
    return fig, out

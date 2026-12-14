"""
One function per figure of Section V. Each returns plain dicts/arrays and caches them on
disk (results/cache/<name>.pkl), so re-running the notebook only redraws plots.

Monte-Carlo sizes: the paper uses 200 runs for Fig. 5. One run here takes minutes (every
slot solves several SDPs per UAV), so n_mc is a parameter; the notebook says which value
produced the committed figures.
"""
import os
import pickle

import numpy as np

from .o2d import Simulator, Scheme, make_users
from .parallel import run_many

HERE = os.path.dirname(os.path.abspath(__file__))
CACHE_DIR = os.path.normpath(os.path.join(HERE, "..", "..", "results", "cache"))

# schemes of Section V (Fig. 4 and Fig. 5 are evaluated "without direction planning")
DYNAMIC_NO_DP = Scheme("dynamic load", dynamic_load=True, direction_planning=False)
FIXED_NO_DP = Scheme("fixed load", dynamic_load=False, direction_planning=False)
FEEDBACK_NO_DP = Scheme("feedback-based", dynamic_load=False, direction_planning=False, feedback_based=True)
PROPOSED_DP = Scheme("proposed (w/ DP)", dynamic_load=True, direction_planning=True)
PROPOSED_NO_DP = Scheme("proposed (w/o DP)", dynamic_load=True, direction_planning=False)


# ---------------------------------------------------------------------------- caching
def cached(name, fn, force=False):
    os.makedirs(CACHE_DIR, exist_ok=True)
    path = os.path.join(CACHE_DIR, name + ".pkl")
    if os.path.exists(path) and not force:
        with open(path, "rb") as f:
            return pickle.load(f)
    out = fn()
    with open(path, "wb") as f:
        pickle.dump(out, f)
    return out


def is_cached(name):
    return os.path.exists(os.path.join(CACHE_DIR, name + ".pkl"))


# ---------------------------------------------------------------------------- one run
LEAN_KEYS = ("slot", "omni", "total_rate", "uav_rate", "user_rate", "assign", "uav_pos", "user_pos")


def single_run(job):
    """job = dict(cfg, scheme, users, seed, n_slots, [keep_all], [prior_users])."""
    sim = Simulator(job["cfg"], job["scheme"], job["users"], seed=job["seed"],
                    executor=job.get("executor"), record_beams=job.get("keep_all", False),
                    prior_users=job.get("prior_users"))
    log = sim.run(job["n_slots"], progress=job.get("progress"))
    if job.get("keep_all"):
        return log
    return [{k: e[k] for k in LEAN_KEYS} for e in log]


def _progress_printer(label):
    def p(e):
        print(f"\r  {label}: slot {e['slot']}  total rate {e['total_rate']:.1f} bps/Hz   ", end="", flush=True)
    return p


# ---------------------------------------------------------------------------- Fig. 7 + Fig. 9
def fig7_scenario(cfg):
    """Sec. V-C: one static UAV at [0, 0], one user at [45, 45 sqrt(3)] moving at 30 m/s, 45 deg.
    That user sits at elevation 138 deg / azimuth 60 deg -- the same direction as Fig. 9."""
    c = cfg.with_(static_uav_xy=((0.0, 0.0),), mobile_uav_xy=(), prior_info_fraction=0.0)
    users = dict(pos=np.array([[45.0, 45.0 * np.sqrt(3), 0.0]]), speed=np.array([30.0]),
                 heading=np.array([np.pi / 4]))
    return c, users


def run_fig7_fig9(cfg, n_slots=5, seed=1):
    c, users = fig7_scenario(cfg)
    out = {}
    for scheme in (Scheme("proposed", direction_planning=False), FEEDBACK_NO_DP):
        log = single_run(dict(cfg=c, scheme=scheme, users=users, seed=seed, n_slots=n_slots, keep_all=True))
        out[scheme.name] = dict(
            Sigma_rad={e["slot"]: e["Sigma_rad"].get(0) for e in log},   # prediction for slot e["slot"]
            beams={e["slot"]: e.get("beams", {}).get(0) for e in log},
            preds={e["slot"]: e.get("preds", {}).get(0) for e in log},
            rate=[e["total_rate"] for e in log])
    return out


# ---------------------------------------------------------------------------- Fig. 3
def run_fig3(cfg, seed=3, n_slots=20, executor=None):
    """16 static users, K_max = 4, full proposed scheme with direction planning."""
    users = make_users(cfg, np.random.default_rng(seed), cfg.n_users, static=True)
    return single_run(dict(cfg=cfg, scheme=PROPOSED_DP, users=users, seed=seed, n_slots=n_slots,
                           executor=executor, progress=_progress_printer("Fig. 3")))


# ---------------------------------------------------------------------------- Fig. 4 + Fig. 5
FIG4_CURVES = [  # (label, scheme, K_max) as in the legend of Fig. 4
    ("Dynamic load matrix, K_max = 2", DYNAMIC_NO_DP, 2),
    ("Dynamic load matrix, K_max = 4", DYNAMIC_NO_DP, 4),
    ("Dynamic load matrix, K_max = 8", DYNAMIC_NO_DP, 8),
    ("Fixed load matrix, K_max = 4", FIXED_NO_DP, 4),
    ("Feedback-based, K_max = 4", FEEDBACK_NO_DP, 4),
]


def run_fig4_fig5(cfg, user_counts=(12, 13, 14, 15, 16, 17, 18), n_mc=1, slot=5, n_workers=None, seed0=100):
    """
    Every (curve, number of users, Monte-Carlo drop) is one independent 5-slot run; runs are
    distributed over the CPU cores. The same user drop is used for every curve (common random
    numbers), so curve-to-curve differences are not drop-to-drop noise.
    Returns {label: {n_users: [user_rate arrays at `slot`, one per drop]}}.
    """
    jobs, keys = [], []
    for n_users in user_counts:
        for mc in range(n_mc):
            seed = seed0 + 1000 * n_users + mc
            users = make_users(cfg, np.random.default_rng(seed), n_users)
            for label, scheme, kmax in FIG4_CURVES:
                jobs.append(dict(cfg=cfg.with_(K_max=kmax), scheme=scheme, users=users, seed=seed, n_slots=slot))
                keys.append((label, n_users))
    logs = run_many(single_run, jobs, n_workers)
    out = {label: {n: [] for n in user_counts} for label, _, _ in FIG4_CURVES}
    for (label, n_users), log in zip(keys, logs):
        out[label][n_users].append(log[slot - 1]["user_rate"])
    return out


# ---------------------------------------------------------------------------- Fig. 6
def run_fig6(cfg, seed=6, n_slots=100, executor=None):
    """16 users with random speed/direction; with vs without direction planning (DP)."""
    users = make_users(cfg, np.random.default_rng(seed), cfg.n_users)
    out = {}
    for scheme in (PROPOSED_DP, PROPOSED_NO_DP):
        out[scheme.name] = single_run(dict(cfg=cfg, scheme=scheme, users=users, seed=seed, n_slots=n_slots,
                                           executor=executor, progress=_progress_printer(scheme.name)))
        print()
    return out


# ---------------------------------------------------------------------------- Fig. 8
FIG8_CURVES = [
    ("Proposed solution, Mt = 8x8", PROPOSED_DP, 8),
    ("Proposed solution, Mt = 6x6", PROPOSED_DP, 6),
    ("Proposed solution, Mt = 4x4", PROPOSED_DP, 4),
    ("Feedback-based, Mt = 6x6", FEEDBACK_NO_DP, 6),
]


def run_fig8(cfg, seed=8, n_slots=10, n_workers=None):
    """Same 16 users for every curve; the four curves run in parallel."""
    users = make_users(cfg, np.random.default_rng(seed), cfg.n_users)
    jobs = [dict(cfg=cfg.with_(Mx=m, My=m), scheme=s, users=users, seed=seed, n_slots=n_slots)
            for _, s, m in FIG8_CURVES]
    logs = run_many(single_run, jobs, n_workers)
    return {label: log for (label, _, _), log in zip(FIG8_CURVES, logs)}


# ---------------------------------------------------------------------------- one entry point
# Monte-Carlo / horizon sizes used for the committed figures (paper values in comments).
# The CLI, scripts/precompute.py and the notebook all read these.
FIG4_N_MC = 1          # paper: not stated
FIG5_N_MC = 4          # paper: 200 (Fig. 5 also reuses the 16-user drop of Fig. 4)
FIG6_SLOTS = 100       # paper: 100

EXPERIMENTS = ("fig7", "fig3", "fig8", "fig6", "fig4", "fig5")   # fig7 also produces fig9


def cache_name(name):
    return {"fig7": "fig7_fig9", "fig9": "fig7_fig9", "fig3": "fig3", "fig8": "fig8",
            "fig6": f"fig6_{FIG6_SLOTS}", "fig4": f"fig4_mc{FIG4_N_MC}", "fig5": f"fig5_mc{FIG5_N_MC}"}[name]


def run_experiment(name, cfg, workers=None, force=False):
    """Compute (or load from cache) the data behind one figure. `name` is fig3 ... fig9."""
    from .parallel import make_pool
    key = cache_name(name)
    if name in ("fig7", "fig9"):
        return cached(key, lambda: run_fig7_fig9(cfg), force)
    if name == "fig3":
        with make_pool(workers) as ex:
            return cached(key, lambda: run_fig3(cfg, executor=ex), force)
    if name == "fig8":
        return cached(key, lambda: run_fig8(cfg, n_workers=workers), force)
    if name == "fig6":
        with make_pool(workers) as ex:
            return cached(key, lambda: run_fig6(cfg, n_slots=FIG6_SLOTS, executor=ex), force)
    if name == "fig4":
        return cached(key, lambda: run_fig4_fig5(cfg, n_mc=FIG4_N_MC, n_workers=workers), force)
    if name == "fig5":
        return cached(key, lambda: run_fig4_fig5(cfg, user_counts=(16,), n_mc=FIG5_N_MC, seed0=5000,
                                                 n_workers=workers), force)
    raise ValueError(f"unknown experiment {name!r}; choose from fig3 ... fig9")


def plot_experiment(name, cfg):
    """Draw one figure from the cache (raises FileNotFoundError if it was never computed)."""
    from ..plotting import figures as F
    key = cache_name(name)
    if not is_cached(key):
        raise FileNotFoundError(f"no cached data for {name}; run the experiment first")
    data = cached(key, lambda: None)
    if name == "fig7":
        return F.fig7(data)
    if name == "fig9":
        c, _ = fig7_scenario(cfg)
        return F.fig9(data, c)[0]
    if name == "fig3":
        return F.fig3(data, cfg)
    if name == "fig8":
        return F.fig8(data)
    if name == "fig6":
        return F.fig6(data)
    if name == "fig4":
        return F.fig4(data, FIG4_CURVES)
    if name == "fig5":
        r5 = {k: dict(v) for k, v in data.items()}
        if is_cached(cache_name("fig4")):            # pool in the 16-user drop of Fig. 4
            r4 = cached(cache_name("fig4"), lambda: None)
            for k in r5:
                r5[k][16] = list(r5[k][16]) + list(r4[k].get(16, []))
        return F.fig5(r5, FIG4_CURVES)
    raise ValueError(f"unknown figure {name!r}")

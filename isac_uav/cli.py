"""
Command-line interface:  python -m isac_uav <command> [options]

The commands follow the pipeline of the paper, from a single equation up to a full figure,
so each step can be run and inspected on its own:

  environment   env          versions of every tool the replication uses
                params       every parameter, with where it comes from
  Sec. II       steering     UPA steering vector and beam gain              eq. (6)
                sensing      echo SNR -> CRLB -> measurement accuracy        eqs. (15)-(24)
                track        one user tracked by one UAV over a few slots    eqs. (25)-(36)
                coverage     confidence ellipse -> coverage set O_{u,k}      eqs. (35)-(36), (45h)
  Sec. IV       beam         SCA-IRM for one UAV                             Alg. 1, eqs. (46)-(55)
                load         initial preference + coalition game             Alg. 2, eqs. (56)-(57)
                plan         Fermat-point targets of the mobile UAVs         Sec. IV-C
  Sec. II-A     slot         the full O2D protocol, slot by slot             all of the above
  Sec. V        experiment   compute (or load) the data of one figure
                figure       draw one figure from cached data
  housekeeping  test | notebook | docs

Every command prints what it computes and which equation it implements.
"""
import argparse
import os
import sys
import time

import numpy as np

ROOT = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))


def _cfg(args):
    from .config import SimConfig
    kw = {}
    if getattr(args, "array", None):
        kw.update(Mx=args.array, My=args.array)
    if getattr(args, "kmax", None):
        kw.update(K_max=args.kmax)
    return SimConfig(**kw)


def _h(title):
    print(f"\n=== {title}")


# ============================================================================ environment
def cmd_env(args):
    import importlib.metadata as md
    import platform
    print(f"python {platform.python_version()} on {platform.system()}  ({os.cpu_count()} CPU cores)")
    for pkg, role in [("numpy", "linear algebra"), ("scipy", "chi-square, Nelder-Mead, sparse"),
                      ("cvxpy", "convex modelling (replaces MATLAB CVX)"), ("scs", "the SDP solver"),
                      ("matplotlib", "figures"), ("nbformat", "notebook building"),
                      ("nbconvert", "notebook execution"), ("pytest", "tests"), ("pdoc", "API docs")]:
        try:
            v = md.version(pkg)
        except md.PackageNotFoundError:
            v = "NOT INSTALLED"
        print(f"  {pkg:11s} {v:14s} {role}")
    import cvxpy
    print("  cvxpy solvers available:", ", ".join(cvxpy.installed_solvers()))


def cmd_params(args):
    import re
    from dataclasses import asdict
    cfg = _cfg(args)
    src = open(os.path.join(ROOT, "isac_uav", "config.py")).read()
    lines = src.splitlines()
    for k, v in asdict(cfg).items():
        tag = ""
        for i, ln in enumerate(lines):
            if re.match(rf"\s+{k}:", ln):
                m = re.search(r"#\s*.*?(\[[^\]]+\])", ln)
                j = i
                while not m and j > 0 and re.match(r"\s+\w+:", lines[j]):   # block comment above
                    j -= 1
                    m = re.search(r"^\s+#.*?(\[[^\]]+\])", lines[j])
                tag = m.group(1) if m else ""
                break
        print(f"  {k:22s} {str(v):45.45s} {tag}")
    print(f"\n  derived: wavelength {cfg.wavelength * 1e3:.0f} mm, P_Tmax {cfg.P_tmax:.2f} W, "
          f"noise {cfg.noise:.2e} W, Mt {cfg.M}")


# ============================================================================ Sec. II
def cmd_steering(args):
    from .models.antenna import UPA
    cfg = _cfg(args)
    upa = UPA(cfg.Mx, cfg.My, cfg.spacing_over_lambda)
    th, ph = np.deg2rad(args.theta), np.deg2rad(args.phi)
    a = upa.steering(th, ph)
    _h(f"eq. (6): steering vector of a {cfg.Mx}x{cfg.My} UPA toward theta={args.theta} deg, phi={args.phi} deg")
    print("  first 6 entries (phases in deg):", np.round(np.rad2deg(np.angle(a[:6])), 1))
    w = a / np.sqrt(upa.M)
    _h("beam gain |a^H(theta+dtheta, phi) w|^2 of the unit-power beam w = a/sqrt(Mt)")
    for off in (0, 1, 2, 5, 10, 20):
        g = upa.gain(w, th + np.deg2rad(off), ph)
        print(f"  {off:3d} deg off: {g:6.2f}  ({10 * np.log10(max(g, 1e-12) / upa.M):6.2f} dB vs full gain Mt={upa.M})")


def cmd_sensing(args):
    from .models.antenna import UPA
    from .models.geometry import relative_spherical
    from .models import sensing as S
    from .tracking.beam_coverage import ellipse_params
    cfg = _cfg(args)
    upa = UPA(cfg.Mx, cfg.My)
    uav = np.array([args.uav[0], args.uav[1], cfg.h])
    user = np.array([args.user[0], args.user[1], 0.0])
    th, ph, d = relative_spherical(uav, user)
    _h("geometry (Fig. 2)")
    print(f"  theta {np.rad2deg(th):.1f} deg, phi {np.rad2deg(ph):.1f} deg, d {d:.1f} m")
    g = S.reflection_coeff(cfg.beta, d)
    w = upa.steering(th, ph) / np.sqrt(upa.M) * np.sqrt(cfg.P_tmax)
    for name, snr0 in [("omnidirectional", S.snr0_omni(cfg.P_tmax, g, cfg.noise)),
                       ("directional (beam on the user)", S.snr0_directional(upa, g, th, ph, [w], cfg.noise))]:
        snr1 = S.snr1(upa, snr0, th, ph, th, ph)
        R = S.measurement_covariance(cfg, th, ph, snr0, snr1)
        _h(f"{name} echo")
        print(f"  SNR0 (per antenna, eq. 15) {10 * np.log10(snr0):7.1f} dB")
        print(f"  SNR1 (after rx beam, eq. 17) {10 * np.log10(snr1):5.1f} dB")
        print(f"  std theta {np.rad2deg(np.sqrt(R[0, 0])):.3f} deg, std phi {np.rad2deg(np.sqrt(R[1, 1])):.3f} deg"
              "   (eqs. 19-22)")
        print(f"  std range {np.sqrt(R[2, 2]):.1e} m, std radial velocity {np.sqrt(R[3, 3]):.1e} m/s"
              "   (eqs. 23-24, floored)")
        print(f"  99 % ellipse semi-axes {np.round(ellipse_params(R[:2, :2])[0], 4)} rad")


def cmd_track(args):
    from .simulation.experiments import fig7_scenario
    from .simulation.o2d import Simulator, Scheme
    from .tracking.beam_coverage import ellipse_params
    cfg, users = fig7_scenario(_cfg(args))
    scheme = Scheme("feedback-based" if args.feedback else "proposed", dynamic_load=False,
                    direction_planning=False, feedback_based=args.feedback)
    _h(f"one static UAV at [0,0], one user at [45, 45 sqrt3] m, 30 m/s toward 45 deg ({scheme.name})")
    print("  slot 1 is omnidirectional; from slot 2 the beam is designed from the EKF prediction")
    sim = Simulator(cfg, scheme, users, seed=args.seed)
    for _ in range(args.slots):
        e = sim.step()
        tr = sim.trackers[0]
        S = e["Sigma_rad"].get(0)
        ax = "-" if S is None else np.round(ellipse_params(S)[0], 4)
        est = "-" if tr is None or tr.n_meas < 2 else f"v {tr.e[3]:5.1f} m/s, heading {np.rad2deg(tr.e[4]):6.1f} deg"
        print(f"  slot {e['slot']}: {'omni' if e['omni'] else 'beam'}  rate {e['total_rate']:5.2f} bps/Hz  "
              f"99% ellipse used this slot {ax} rad  | tracker after update: {est}")
    print("  truth: v 30.0 m/s, heading 45.0 deg")


def cmd_coverage(args):
    from .tracking.beam_coverage import coverage_points, ellipse_params
    cfg = _cfg(args)
    s = np.deg2rad(args.sigma)
    Sigma = np.diag([s, s]) ** 2
    t, p = coverage_points(np.deg2rad(138), np.deg2rad(60), Sigma, cfg.confidence, cfg.coverage_res_deg,
                           cfg.max_coverage_points)
    _h(f"coverage set O_(u,k) for an angular std of {args.sigma} deg (eqs. 35-36, 45h)")
    print(f"  99 % ellipse semi-axes {np.round(np.rad2deg(ellipse_params(Sigma)[0]), 3)} deg")
    print(f"  grid points at {cfg.coverage_res_deg} deg spacing inside the ellipse: {len(t)}")
    print(f"  -> {len(t)} linear constraints a^H(o) W a(o) + B tr(W) >= a^H(c) W a(c) per user")


def _demo_uav(cfg, sigma_deg):
    from .models.antenna import UPA
    from .models.channel import los_channel
    from .models.geometry import relative_spherical
    from .tracking.beam_coverage import coverage_points
    from .simulation.o2d import solver_settings
    upa = UPA(cfg.Mx, cfg.My)
    uav = np.array([50.0, 50.0, cfg.h])
    users = np.array([[80, 90, 0], [20, 40, 0], [100, 10, 0.0]])
    th, ph, d = relative_spherical(uav, users)
    H, cov, steer, hv = [], [], [], []
    for k in range(len(users)):
        h = los_channel(upa, cfg.alpha, cfg.wavelength, th[k], ph[k], d[k]) / np.sqrt(cfg.noise)
        hv.append(h)
        H.append(np.outer(h, h.conj()))
        t, p = coverage_points(th[k], ph[k], np.eye(2) * np.deg2rad(sigma_deg) ** 2)
        cov.append((upa.lag_phasors(t, p), upa.lag_phasors(th[k], ph[k])[0], upa.steering(t, p),
                    upa.steering(th[k], ph[k])))
        steer.append(upa.steering(th[k], ph[k]))
    job = dict(H=H, coverage=cov, lag_op=upa.lag_op, P_max=cfg.P_tmax, gamma=cfg.qos_gamma,
               B_values=[b * upa.M for b in cfg.B_ladder], steer=steer, cfg=solver_settings(cfg))
    return upa, np.array(hv), th, ph, job


def cmd_beam(args):
    from .optimization.sca_irm import sca_irm
    from .models.channel import directional_sinr, rate
    cfg = _cfg(args)
    upa, hv, th, ph, job = _demo_uav(cfg, args.sigma)
    _h(f"Alg. 1 for one UAV at [50,50] with 3 users, angular std {args.sigma} deg, {cfg.Mx}x{cfg.My} array")
    print(f"  coverage points per user: {[len(c[0]) for c in job['coverage']]}")
    t = time.time()
    out = sca_irm(job)
    i = out["info"]
    print(f"  SCA iterations {i['sca_iters']} ({i['t_sca']:.1f} s), B_k = {i['B']:.2f} "
          f"(= {i['B'] / upa.M:.2f} Mt), QoS dropped: {i['qos_dropped']}")
    print(f"  IRM iterations per user {i['irm_iters']} ({i['t_irm']:.1f} s), skipped (already rank 1): {i['irm_skipped']}")
    print(f"  lambda_2 / tr(W) per user (0 = rank one): {np.round(i['rank1_ratio'], 5)}")
    r = rate(directional_sinr(hv, out["w"], 1.0))
    print(f"  rates (bps/Hz): {np.round(r, 2)}   total {r.sum():.2f}   ({time.time() - t:.1f} s)")
    for k in range(len(hv)):
        print(f"  user {k}: beam gain toward the predicted direction "
              f"{upa.gain(out['w'][k], th[k], ph[k]) / (np.sum(np.abs(out['w'][k]) ** 2) * upa.M):.3f} of full gain")
    zf = np.linalg.pinv(hv.conj()).T
    zf = zf / np.linalg.norm(zf, axis=1, keepdims=True) * np.sqrt(cfg.P_tmax / len(hv))
    print(f"  reference, zero-forcing with equal power (no coverage constraint): "
          f"{np.round(rate(directional_sinr(hv, zf, 1.0)), 2)}")


def _drop(args, cfg):
    from .simulation.o2d import make_users
    return make_users(cfg, np.random.default_rng(args.seed), args.users)["pos"]


def cmd_load(args):
    from .optimization.coalition import initial_preference, coalition_game, coalition_rate
    from .models.antenna import UPA
    cfg = _cfg(args)
    users = _drop(args, cfg)
    uavs = np.array([[x, y, cfg.h] for x, y in list(cfg.static_uav_xy) + list(cfg.mobile_uav_xy)])
    U = len(uavs)
    upa = UPA(cfg.Mx, cfg.My)
    active = np.array([True] * len(cfg.static_uav_xy) + [False] * len(cfg.mobile_uav_xy))
    a0 = initial_preference(users, uavs, active, cfg.K_max, cfg.radius)
    _h(f"initial preference, static UAVs only (slot 1), {args.users} users, K_max {cfg.K_max}")
    print(f"  assignment {a0.tolist()}  (-1 = unconnected)")
    print(f"  users per UAV {np.bincount(a0[a0 >= 0], minlength=U).tolist()}, unconnected {np.sum(a0 < 0)}")
    a1, hist = coalition_game(a0, users, uavs, np.ones(U, bool), cfg.K_max, cfg.radius, upa, cfg)
    _h("coalition game with the mobile UAVs joined (Alg. 2; rates of eq. 56 with steering beams + water-filling)")
    print(f"  total rate per round {np.round(hist, 2).tolist()}")
    print(f"  users per UAV {np.bincount(a1[a1 >= 0], minlength=U).tolist()}, unconnected {np.sum(a1 < 0)}")
    for u in range(U):
        m = np.where(a1 == u)[0]
        print(f"  UAV {u + 1}: users {m.tolist()}  R_u(A_u) = {coalition_rate(uavs[u], users[m], upa, cfg):.2f}")


def cmd_plan(args):
    from .optimization.coalition import initial_preference
    from .optimization.direction import plan_targets
    cfg = _cfg(args)
    users = _drop(args, cfg)
    uavs = np.array([[x, y, cfg.h] for x, y in list(cfg.static_uav_xy) + list(cfg.mobile_uav_xy)])
    a = initial_preference(users, uavs, np.ones(len(uavs), bool), cfg.K_max, cfg.radius)
    mob = list(range(len(cfg.static_uav_xy), len(uavs)))
    targets = plan_targets(mob, uavs, a, users, np.ones(len(users), bool))
    _h("direction planning (Sec. IV-C) after the nearest-UAV load")
    print(f"  unconnected users {np.where(a < 0)[0].tolist()}")
    for u in mob:
        t = targets[u]
        if t is None:
            print(f"  UAV {u + 1}: no target, hovers")
            continue
        dist = np.linalg.norm(t - uavs[u, :2])
        print(f"  UAV {u + 1} at {uavs[u, :2].tolist()} -> Fermat point {np.round(t, 1).tolist()}, "
              f"{dist:.1f} m away = {dist / (cfg.mobile_uav_speed * cfg.slot_T):.0f} slots at {cfg.mobile_uav_speed} m/s")


def cmd_slot(args):
    from .simulation.o2d import Simulator, Scheme, make_users
    from .simulation.parallel import make_pool
    cfg = _cfg(args)
    users = make_users(cfg, np.random.default_rng(args.seed), args.users)
    scheme = Scheme(args.scheme, dynamic_load=args.scheme != "fixed", direction_planning=not args.no_dp,
                    feedback_based=args.scheme == "feedback")
    _h(f"O2D protocol: {args.users} users, scheme {scheme}")
    with make_pool(args.workers) as ex:
        sim = Simulator(cfg, scheme, users, seed=args.seed, executor=ex)
        for _ in range(args.slots):
            t = time.time()
            e = sim.step()
            a = e["assign"]
            print(f"  slot {e['slot']:3d} {'omni' if e['omni'] else 'beam'}  total {e['total_rate']:6.1f} bps/Hz  "
                  f"per UAV {np.round(e['uav_rate'], 1).tolist()}  loads {np.bincount(a[a >= 0], minlength=sim.net.U).tolist()}"
                  f"  unconnected {np.sum(a < 0)}  B {sorted(set(float(round(b / sim.upa.M, 2)) for b in e['B'].values()))} Mt"
                  f"  ({time.time() - t:.0f} s)", flush=True)


# ============================================================================ Sec. V
def cmd_experiment(args):
    from .simulation import experiments as X
    cfg = _cfg(args)
    for name in args.names:
        state = "recomputing" if args.force or not X.is_cached(X.cache_name(name)) else "loading cache"
        print(f"=== {name}: {state} ({X.cache_name(name)}.pkl)", flush=True)
        t = time.time()
        X.run_experiment(name, cfg, workers=args.workers, force=args.force)
        print(f"=== {name} ready in {(time.time() - t) / 60:.1f} min")


def cmd_figure(args):
    import matplotlib
    matplotlib.use("Agg")
    from .simulation import experiments as X
    from .plotting.figures import FIG_DIR
    cfg = _cfg(args)
    for name in args.names:
        X.plot_experiment(name, cfg)
        print(f"{name}: saved in {os.path.relpath(FIG_DIR, os.getcwd())}/")


# ============================================================================ housekeeping
def cmd_test(args):
    import subprocess
    sys.exit(subprocess.call([sys.executable, "-m", "pytest", os.path.join(ROOT, "tests"), "-q"], cwd=ROOT))


def cmd_notebook(args):
    import subprocess
    cmd = [sys.executable, "-m", "jupyter", "nbconvert", "--to", "notebook", "--execute", "--inplace",
           "--ExecutePreprocessor.timeout=-1", os.path.join(ROOT, "replication.ipynb")]
    sys.exit(subprocess.call(cmd, cwd=ROOT))


def cmd_docs(args):
    import subprocess
    out = os.path.join(ROOT, "docs", "api")
    cmd = [sys.executable, "-m", "pdoc", "isac_uav", "-o", out, "--docformat", "google", "--no-search"]
    rc = subprocess.call(cmd, cwd=ROOT)
    if rc == 0:
        # default values such as CACHE_DIR contain this machine's absolute path: make them portable
        for dirpath, _, files in os.walk(out):
            for f in files:
                if f.endswith(".html"):
                    p = os.path.join(dirpath, f)
                    s = open(p, encoding="utf-8").read()
                    if ROOT in s:
                        open(p, "w", encoding="utf-8").write(s.replace(ROOT, "&lt;repository root&gt;"))
        print(f"API reference written to {os.path.relpath(out, os.getcwd())}/ ; open docs/index.html")
        import runpy                                     # then the sidebar tree of the hand-written pages
        runpy.run_path(os.path.join(ROOT, "scripts", "build_docs.py"))["build"]()
    sys.exit(rc)


# ============================================================================ parser
def build_parser():
    p = argparse.ArgumentParser(prog="python -m isac_uav", description=__doc__,
                                formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = p.add_subparsers(dest="cmd", required=True)

    def add(name, fn, help_):
        sp = sub.add_parser(name, help=help_, description=help_)
        sp.set_defaults(fn=fn)
        return sp

    add("env", cmd_env, "versions of the tools used")
    sp = add("params", cmd_params, "all parameters with their source")
    sp.add_argument("--array", type=int, help="UPA size N (N x N)")
    sp = add("steering", cmd_steering, "eq. (6): steering vector and beam gain")
    sp.add_argument("--theta", type=float, default=138.0, help="elevation from +z, deg")
    sp.add_argument("--phi", type=float, default=60.0, help="azimuth, deg")
    sp.add_argument("--array", type=int)
    sp = add("sensing", cmd_sensing, "eqs. (15)-(24): echo SNR and measurement accuracy")
    sp.add_argument("--uav", type=float, nargs=2, default=[0.0, 0.0], metavar=("X", "Y"))
    sp.add_argument("--user", type=float, nargs=2, default=[45.0, 45.0 * np.sqrt(3)], metavar=("X", "Y"))
    sp.add_argument("--array", type=int)
    sp = add("track", cmd_track, "eqs. (25)-(36): track one user (the Fig. 7 scenario)")
    sp.add_argument("--slots", type=int, default=5)
    sp.add_argument("--feedback", action="store_true", help="feedback-based benchmark (1/10 sensing gain)")
    sp.add_argument("--seed", type=int, default=1)
    sp = add("coverage", cmd_coverage, "eqs. (35)-(36): coverage set from an angular uncertainty")
    sp.add_argument("--sigma", type=float, default=2.0, help="angular std, deg")
    sp = add("beam", cmd_beam, "Alg. 1: SCA-IRM for one UAV with 3 users")
    sp.add_argument("--sigma", type=float, default=0.3, help="angular std of the predictions, deg")
    sp.add_argument("--array", type=int)
    for name, fn, h in [("load", cmd_load, "Alg. 2: initial preference + coalition game"),
                        ("plan", cmd_plan, "Sec. IV-C: Fermat-point targets of the mobile UAVs")]:
        sp = add(name, fn, h)
        sp.add_argument("--users", type=int, default=16)
        sp.add_argument("--seed", type=int, default=3)
        sp.add_argument("--kmax", type=int)
    sp = add("slot", cmd_slot, "run the full O2D protocol slot by slot")
    sp.add_argument("--slots", type=int, default=3)
    sp.add_argument("--users", type=int, default=16)
    sp.add_argument("--seed", type=int, default=7)
    sp.add_argument("--scheme", choices=["proposed", "fixed", "feedback"], default="proposed")
    sp.add_argument("--no-dp", action="store_true", help="disable direction planning")
    sp.add_argument("--kmax", type=int)
    sp.add_argument("--array", type=int)
    sp.add_argument("--workers", type=int, help="processes (default: all cores)")
    names = ["fig3", "fig4", "fig5", "fig6", "fig7", "fig8", "fig9"]
    sp = add("experiment", cmd_experiment, "compute or load the data of figures (slow!)")
    sp.add_argument("names", nargs="+", choices=names)
    sp.add_argument("--force", action="store_true", help="ignore the cache")
    sp.add_argument("--workers", type=int)
    sp = add("figure", cmd_figure, "draw figures from cached data into results/figures/")
    sp.add_argument("names", nargs="+", choices=names)
    add("test", cmd_test, "run the unit tests")
    add("notebook", cmd_notebook, "execute replication.ipynb in place")
    add("docs", cmd_docs, "regenerate the API reference (docs/api) and the docs sidebar")
    return p


def main(argv=None):
    args = build_parser().parse_args(argv)
    args.fn(args)

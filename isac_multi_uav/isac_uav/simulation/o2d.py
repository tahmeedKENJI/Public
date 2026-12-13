"""
The omnidirectional-to-directional (O2D) ISAC protocol, Sec. II-A, run slot by slot.

One ISAC frame = N_L slots.
  Slot 1 of a frame (omnidirectional):
      * the load matrix is (re)built with the nearest-UAV preference rule,
      * users that are loaded communicate with the omni signal  -> SINR eq. (8),
      * every user inside a UAV's radius is sensed with the omni echo (this is how new
        users are found). In the very first slot only the static UAVs fly and they have
        "vague sensing data" about some of the users.
  Slots 2..N_L (directional):
      * predict every detected user from its tracker (EKF, eqs. 29-31)
      * load optimisation (coalition game, Alg. 2)              [dynamic-load schemes]
      * beam optimisation per UAV (SCA-IRM, Alg. 1)             [in parallel over UAVs]
      * users communicate over the directional beams -> SINR eq. (9), rate eq. (10)
      * echoes of the same beams update the trackers  (eqs. 15-24, then 32-34)
  After every slot the mobile UAVs fly toward their Fermat-point target (Sec. IV-C)
  [direction-planning schemes] and the users move.

Reported rates are computed with the TRUE channels (eq. 4); the optimiser only ever sees
the PREDICTED channels (eq. 43). That gap is exactly what sensing accuracy buys.
"""
from dataclasses import dataclass

import numpy as np

from ..models.antenna import UPA
from ..models.channel import los_channel, omni_sinr, directional_sinr, rate
from ..models.geometry import relative_spherical, horizontal_distance
from ..models import sensing as sens
from ..tracking.ekf import UserTracker
from ..tracking.beam_coverage import coverage_points
from ..optimization.sca_irm import sca_irm
from ..optimization.coalition import initial_preference, coalition_game
from ..optimization.direction import plan_targets, step_toward
from .network import Network


@dataclass(frozen=True)
class Scheme:
    """Which parts of the proposed framework are switched on."""
    name: str = "proposed"
    dynamic_load: bool = True          # coalition game (Sec. IV-B); False = "fixed load matrix"
    direction_planning: bool = True    # mobile UAVs fly to Fermat points (Sec. IV-C)
    feedback_based: bool = False       # the benchmark of [27]: 1/10 sensing gain, 0.9 rate


PROPOSED = Scheme("proposed")
FIXED_LOAD = Scheme("fixed load", dynamic_load=False)
FEEDBACK = Scheme("feedback-based", dynamic_load=False, feedback_based=True)


def make_users(cfg, rng, n_users=None, static=False):
    """Users uniform in the area, random speed and heading (Sec. V)."""
    n = n_users or cfg.n_users
    half = cfg.area / 2
    pos = np.c_[rng.uniform(-half, half, (n, 2)), np.zeros(n)]
    speed = np.zeros(n) if static else rng.uniform(*cfg.user_speed_range, n)
    heading = rng.uniform(-np.pi, np.pi, n)
    return dict(pos=pos, speed=speed, heading=heading)


def solver_settings(cfg):
    return dict(solver=cfg.solver, solver_eps=cfg.solver_eps, sca_lmax=cfg.sca_lmax, sca_eps1=cfg.sca_eps1,
                irm_eps2=cfg.irm_eps2, irm_qmax=cfg.irm_qmax, irm_w=cfg.irm_w)


class Simulator:
    def __init__(self, cfg, scheme, users, seed=0, executor=None, record_beams=False, prior_users=None):
        self.cfg, self.scheme = cfg, scheme
        self.rng = np.random.default_rng(seed)
        self.upa = UPA(cfg.Mx, cfg.My, cfg.spacing_over_lambda)
        self.net = Network(cfg)
        self.executor = executor
        self.record_beams = record_beams
        self.K = len(users["pos"])
        self.user_pos = np.array(users["pos"], float)
        self.user_speed = np.array(users["speed"], float)
        self.user_heading = np.array(users["heading"], float)
        self.trackers = [None] * self.K
        self.assign = -np.ones(self.K, dtype=int)
        self.prev_beams = {}                       # u -> (tuple(users), list of W) for warm starts
        self.prior_users = prior_users
        self.slot = 0
        self.log = []

    # ================================================================== helpers
    def _true_relative(self, u, k, slot):
        th, ph, d = relative_spherical(self.net.uav_pos(u, slot), self.user_pos[k])
        return float(th), float(ph), float(d)

    def _nearest_active(self, k, active, slot):
        best, best_d = -1, np.inf
        for u in range(self.net.U):
            if not active[u]:
                continue
            dist = horizontal_distance(self.net.uav_pos(u, slot), self.user_pos[k])
            if dist <= self.cfg.radius and dist < best_d:
                best, best_d = u, dist
        return best

    def _sense(self, k, u, slot, beams, omni):
        """Generate one measurement of user k by UAV u and feed it to the tracker."""
        cfg = self.cfg
        th, ph, d = self._true_relative(u, k, slot)
        g = sens.reflection_coeff(cfg.beta, d)
        if omni:
            snr0 = sens.snr0_omni(cfg.P_tmax, g, cfg.noise)
        else:
            w = beams.get(u, {}).get("w")
            snr0 = sens.snr0_directional(self.upa, g, th, ph, w, cfg.noise)       # eq. (15)
        if self.scheme.feedback_based:
            snr0 *= cfg.feedback_sensing_gain
        if snr0 < 1e-9:
            return
        tr = self.trackers[k]
        if tr is None:
            tr = self.trackers[k] = UserTracker(cfg, u, self.net)
        tr.handover(u, self.net)
        if tr.n_meas > 0:
            p = tr.prediction(slot, self.net)
            th_rx, ph_rx = p["theta"], p["phi"]
        else:                                     # first detection: the MUSIC search finds it
            th_rx, ph_rx = th, ph
        snr1 = sens.snr1(self.upa, snr0, th_rx, ph_rx, th, ph)                      # eq. (17)
        R = sens.measurement_covariance(cfg, th, ph, snr0, snr1)                   # eqs. (19)-(28)
        m_true = sens.true_measurement(th, ph, d, self.user_speed[k], self.user_heading[k])
        tr.update(slot, sens.draw_measurement(self.rng, m_true, R), R, self.net)

    def _beam_job(self, u, users, preds, slot):
        cfg, upa = self.cfg, self.upa
        H, cov, steer = [], [], []
        for k in users:
            p = preds[k]
            h = los_channel(upa, cfg.alpha, cfg.wavelength, p["theta"], p["phi"], p["d"]) / np.sqrt(cfg.noise)
            H.append(np.outer(h, h.conj()))                                        # eq. (43)
            t, f = coverage_points(p["theta"], p["phi"], p["Sigma_rad"], cfg.confidence,
                                   cfg.coverage_res_deg, cfg.max_coverage_points)  # O_{u,k}
            cov.append((upa.lag_phasors(t, f), upa.lag_phasors(p["theta"], p["phi"])[0],
                        upa.steering(t, f), upa.steering(p["theta"], p["phi"])))
            steer.append(upa.steering(p["theta"], p["phi"]))
        prev = self.prev_beams.get(u)
        W_init = prev[1] if prev is not None and prev[0] == tuple(users) else None
        return dict(H=H, coverage=cov, lag_op=upa.lag_op, P_max=cfg.P_tmax, gamma=cfg.qos_gamma,
                    B_values=[b * upa.M for b in cfg.B_ladder], steer=steer, W_init=W_init,
                    cfg=solver_settings(cfg))

    # ================================================================== one slot
    def step(self):
        cfg, net = self.cfg, self.net
        self.slot += 1
        s = self.slot
        frame_slot = (s - 1) % cfg.frame_len + 1
        omni = frame_slot == 1
        net.snapshot(s)
        active = net.active(s)

        if s == 1:
            self._initial_vague_info(active)

        detected = np.array([t is not None and t.n_meas > 0 for t in self.trackers])
        preds = {k: self.trackers[k].prediction(s, net) for k in range(self.K) if detected[k]}
        est_pos = np.array([preds[k]["pos"] if detected[k] else [np.nan] * 3 for k in range(self.K)])
        Srad = {k: preds[k]["Sigma_rad"] for k in preds}

        # ---------------- load matrix
        def preference():
            a = -np.ones(self.K, dtype=int)
            idx = np.where(detected)[0]
            if len(idx):
                a[idx] = initial_preference(est_pos[idx], net.pos, active, cfg.K_max, cfg.radius)
            return a

        if omni or not self.scheme.dynamic_load:
            self.assign = preference()
        else:
            a = self.assign.copy()
            a[~detected] = -1
            a[(a >= 0) & ~active[np.maximum(a, 0)]] = -1
            idx = np.where(detected)[0]
            a_sub, _ = coalition_game(a[idx], est_pos[idx], net.pos, active, cfg.K_max, cfg.radius,
                                      self.upa, cfg, rng=self.rng)
            a[idx] = a_sub
            self.assign = a

        # handover: each loaded user is now tracked by its serving UAV
        for k in np.where(self.assign >= 0)[0]:
            self.trackers[k].handover(self.assign[k], net)
            preds[k] = self.trackers[k].prediction(s, net)
            Srad[k] = preds[k]["Sigma_rad"]

        # ---------------- transmission
        user_rate = np.zeros(self.K)
        beams = {}
        for u in range(net.U):
            users = list(np.where(self.assign == u)[0])
            if not users or not active[u]:
                continue
            if omni:
                for k in users:
                    _, _, d = self._true_relative(u, k, s)
                    user_rate[k] = rate(omni_sinr(cfg.alpha, cfg.P_tmax, d, len(users), cfg.noise))  # eq. (8)
            else:
                beams[u] = {"users": users}
        if not omni and beams:
            uav_ids = list(beams)
            jobs = [self._beam_job(u, beams[u]["users"], preds, s) for u in uav_ids]
            outs = list(self.executor.map(sca_irm, jobs)) if self.executor else [sca_irm(j) for j in jobs]
            for u, out in zip(uav_ids, outs):
                users = beams[u]["users"]
                beams[u].update(w=out["w"], info=out["info"])
                self.prev_beams[u] = (tuple(users), [np.outer(w, w.conj()) for w in out["w"]])
                Htrue = np.array([los_channel(self.upa, cfg.alpha, cfg.wavelength, *self._true_relative(u, k, s))
                                  for k in users])
                user_rate[users] = rate(directional_sinr(Htrue, out["w"], cfg.noise))         # eqs. (9)-(10)
        if self.scheme.feedback_based:
            user_rate *= cfg.feedback_rate_factor

        # ---------------- sensing
        for k in range(self.K):
            if self.assign[k] >= 0:
                u = self.assign[k]
            elif omni or detected[k]:
                u = self._nearest_active(k, active, s)
            else:
                continue                          # undetected users are only found by omni sensing
            if u >= 0:
                self._sense(k, u, s, beams, omni)

        # ---------------- record
        uav_rate = np.array([user_rate[self.assign == u].sum() for u in range(net.U)])
        entry = dict(slot=s, omni=omni, total_rate=float(user_rate.sum()), uav_rate=uav_rate,
                     user_rate=user_rate.copy(), assign=self.assign.copy(), uav_pos=net.pos.copy(),
                     user_pos=self.user_pos.copy(), est_pos=est_pos, Sigma_rad=Srad,
                     B={u: beams[u]["info"]["B"] for u in beams},
                     qos_dropped={u: beams[u]["info"]["qos_dropped"] for u in beams})
        if self.record_beams:
            entry["beams"] = {u: dict(users=beams[u]["users"], w=beams[u]["w"]) for u in beams}
            entry["preds"] = preds
        self.log.append(entry)

        # ---------------- motion: mobile UAVs (direction planning), then users
        new_pos, vels = net.pos.copy(), [(0.0, 0.0)] * net.U
        if self.scheme.direction_planning:
            mob = [u for u in net.mobile_ids if active[u]]
            if mob:
                detected_now = np.array([t is not None and t.n_meas > 0 for t in self.trackers])
                est_now = np.array([self.trackers[k].prediction(s + 1, net)["pos"] if detected_now[k] else [0, 0, 0]
                                    for k in range(self.K)])
                targets = plan_targets(mob, net.pos, self.assign, est_now, detected_now)
                for u in mob:
                    new_pos[u], vels[u] = step_toward(net.pos[u], targets[u], cfg.mobile_uav_speed, cfg.slot_T)
        net.set_motion(s, new_pos, vels)
        self._move_users()
        return entry

    def _initial_vague_info(self, active):
        """Sec. II-A: in slot 1 the static UAVs already have vague sensing data about some users."""
        cfg = self.cfg
        self.net.snapshot(0)
        chosen = self.prior_users
        if chosen is None:
            n = int(round(cfg.prior_info_fraction * self.K))
            chosen = self.rng.choice(self.K, n, replace=False)
        for k in chosen:
            u = self._nearest_active(k, active, 1)
            if u >= 0:
                self._sense(k, u, 0, {}, omni=True)

    def _move_users(self):
        cfg = self.cfg
        T = cfg.slot_T
        self.user_pos[:, 0] += self.user_speed * T * np.cos(self.user_heading)
        self.user_pos[:, 1] += self.user_speed * T * np.sin(self.user_heading)
        self.user_speed = np.maximum(self.user_speed + self.rng.normal(0, cfg.sigma_v, self.K), 0)
        self.user_heading += self.rng.normal(0, np.deg2rad(cfg.sigma_phiv_deg), self.K)

    def run(self, n_slots, progress=None):
        for _ in range(n_slots):
            e = self.step()
            if progress:
                progress(e)
        return self.log

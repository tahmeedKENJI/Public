"""
Per-user tracker: initialisation (eqs. 25-26) followed by the EKF (eqs. 29-34).

Life of a tracker (Sec. II-B-3):
  1st measurement  -> position only (eq. 25). Velocity unknown, so the prediction for the
                      next slot is "the user stays where it is" plus evolution noise.
  2nd measurement  -> direction of motion from the two positions (eq. 26). The speed is not
                      specified in the paper; we take it from the measured Doppler
                      (radial velocity = v sin(theta) cos(phi - phi_v), eq. 14).
  3rd measurement+ -> standard EKF ("EKF will be performed after slot 3").

The tracker lives in the coordinates of its *anchor* UAV (the UAV that senses the user).
When the user is handed over to another UAV, `handover` converts state and covariance.

The tracker needs to know where its anchor was and how it moved; it asks a `net` object:
    net.uav_pos(u, slot) -> (x, y, h)      net.uav_vel(u, slot) -> (v^U, phi^U) during slot
    net.model_for(u)     -> StaticUAVModel or MobileUAVModel
"""
import numpy as np

from .evolution import numerical_jacobian, measurement_residual
from ..models.geometry import wrap_angle


class UserTracker:
    def __init__(self, cfg, anchor, net):
        self.cfg = cfg
        self.anchor = anchor
        self.model = net.model_for(anchor)
        self.e = None          # posterior state  \bar e_n
        self.P = None          # posterior covariance MSE_n
        self.slot = None       # slot of the posterior
        self.n_meas = 0
        self.first_global = None
        self.first_slot = None

    # ------------------------------------------------------------ helpers
    def _wrap(self, e):
        e = np.array(e, float)
        for i in self.model.angle_idx:
            e[i] = wrap_angle(e[i])
        e[4] = wrap_angle(e[4])
        return e

    def _position_cov_from_measurement(self, m, R, uav_pos):
        """Covariance of the position part of the state implied by one measurement."""
        f = lambda mm: self.model.from_measurement(np.r_[mm, m[3]], uav_pos)[:3]
        J = numerical_jacobian(f, m[:3])
        return J @ R[:3, :3] @ J.T

    # ------------------------------------------------------------ prediction, eqs. (29)-(31)
    def predict_to(self, slot, net):
        """Return (e_{n|n-1}, MSE_{n|n-1}) for `slot` without changing the posterior."""
        e, P = self.e.copy(), self.P.copy()
        for s in range(self.slot, slot):
            vel = net.uav_vel(self.anchor, s)
            if self.n_meas < 2:
                # no velocity knowledge yet: stay put, accumulate evolution noise
                e = self.model.g(np.r_[e[:3], 0.0, 0.0], vel)
                P = P + self.model.Q
            else:
                G = numerical_jacobian(lambda x: self.model.g(x, vel), e)   # eq. (30), G_{n-1}
                e = self.model.g(e, vel)                                    # eq. (29)
                P = G @ P @ G.T + self.model.Q                               # eq. (31)
        return self._wrap(e), 0.5 * (P + P.T)

    def prediction(self, slot, net):
        """Everything the beam designer needs: predicted angles, distance, Sigma^rad, position."""
        e, P = self.predict_to(slot, net)
        th, ph, d = self.model.angles(e)
        Srad = self.model.angle_cov(e, P)
        pos = self.model.to_global(e, net.uav_pos(self.anchor, slot))[:3]
        return dict(theta=float(th), phi=float(ph), d=float(d), Sigma_rad=Srad, pos=pos)

    # ------------------------------------------------------------ measurement update
    def update(self, slot, m, R, net):
        cfg = self.cfg
        uav_pos = net.uav_pos(self.anchor, slot)
        if self.n_meas == 0:                                  # eq. (25): position only
            self.e = self.model.from_measurement(m, uav_pos)
            self.P = np.zeros((5, 5))
            self.P[:3, :3] = self._position_cov_from_measurement(m, R, uav_pos)
            self.P[3, 3] = cfg.init_sigma_v ** 2
            self.P[4, 4] = np.pi ** 2
            self.first_global = self.model.to_global(self.e, uav_pos)
            self.first_slot = slot
        elif self.n_meas == 1:                                # eq. (26): direction of motion
            e2 = self.model.from_measurement(m, uav_pos)
            g2 = self.model.to_global(e2, uav_pos)
            delta = g2[:2] - self.first_global[:2]
            phiv = np.arctan2(delta[1], delta[0])             # eq. (26)
            th, ph = m[0], m[1]
            proj = np.sin(th) * np.cos(ph - phiv)
            gap_T = (slot - self.first_slot) * cfg.slot_T
            if abs(proj) > 0.3:                               # [ASSUMED] Doppler-based speed
                v = m[3] / proj
            else:                                             # Doppler uninformative: use displacement
                v = np.linalg.norm(delta) / gap_T
            if v < 0:                                         # Doppler says it moves the other way
                phiv, v = wrap_angle(phiv + np.pi), -v
            v = float(np.clip(v, 0.0, cfg.max_user_speed))
            self.e = self._wrap(np.r_[e2[:3], v, phiv])
            self.P = np.zeros((5, 5))
            self.P[:3, :3] = self._position_cov_from_measurement(m, R, uav_pos)
            sigma_pos = m[2] * np.sqrt(R[0, 0] + R[1, 1])     # range x angular error
            sigma_phiv = min(np.pi, np.sqrt(2) * sigma_pos / max(np.linalg.norm(delta), 1e-6))
            self.P[3, 3] = cfg.init_sigma_v ** 2
            self.P[4, 4] = sigma_phiv ** 2
        else:                                                 # EKF, eqs. (29)-(34)
            e_pred, P_pred = self.predict_to(slot, net)
            H = numerical_jacobian(self.model.h, e_pred)       # eq. (30), H_n
            S = H @ P_pred @ H.T + R
            K = P_pred @ H.T @ np.linalg.inv(S)               # eq. (32)
            innov = measurement_residual(m, self.model.h(e_pred))
            self.e = self._wrap(e_pred + K @ innov)           # eq. (33)
            P = (np.eye(5) - K @ H) @ P_pred                  # eq. (34)
            self.P = 0.5 * (P + P.T)
        self.slot = slot
        self.n_meas += 1

    # ------------------------------------------------------------ handover to another UAV
    def handover(self, new_anchor, net):
        if new_anchor == self.anchor:
            return
        if self.e is None:
            self.anchor, self.model = new_anchor, net.model_for(new_anchor)
            return
        old_pos = net.uav_pos(self.anchor, self.slot)
        new_pos = net.uav_pos(new_anchor, self.slot)
        new_model = net.model_for(new_anchor)
        J1 = numerical_jacobian(lambda x: self.model.to_global(x, old_pos), self.e)
        G = self.model.to_global(self.e, old_pos)
        J2 = numerical_jacobian(lambda x: new_model.from_global(x, new_pos), G)
        P = J2 @ (J1 @ self.P @ J1.T) @ J2.T
        self.anchor, self.model = new_anchor, new_model
        self.e = self._wrap(new_model.from_global(G, new_pos))
        self.P = 0.5 * (P + P.T)

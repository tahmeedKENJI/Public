"""
The two state-space models the EKF runs on.

StaticUAVModel  (Sec. II-B):  state e = [theta, phi, d, v, phi_v]
                              evolution g(.) = eq. (11), measurement h(.) = eqs. (13)-(14)
MobileUAVModel  (Sec. II-C):  state e = [x^U, y^U, z^U, v, phi_v]  (user relative to UAV)
                              evolution g(.) = eq. (37), measurement h(.) = eq. (38)

Both expose the same small interface so the EKF does not care which one it runs:
    g(e, uav_vel)        one-slot prediction (uav_vel = (v^U, phi^U) during the slot)
    h(e)                 noise-free measurement [theta, phi, range, radial velocity]
    Q                    evolution-noise covariance (eq. 27 and its mobile analogue)
    angles(e)            (theta, phi, d) implied by a state
    angle_cov(e, P)      Sigma^rad: covariance of (theta, phi). For the static model that is
                         the top-left 2x2 of P (eq. 36); for the mobile model it is (40)-(42).
    to_global / from_global   convert to/from a UAV-independent description
                         [x, y, z, v, phi_v], used when a user is handed over to another UAV.
"""
import numpy as np

from ..models.geometry import wrap_angle


def numerical_jacobian(f, x, eps=None):
    """Central-difference Jacobian. The paper only says 'the Jacobians should be calculated'."""
    x = np.asarray(x, float)
    f0 = np.asarray(f(x))
    J = np.zeros((f0.size, x.size))
    for i in range(x.size):
        step = eps[i] if eps is not None else 1e-6 * max(1.0, abs(x[i]))
        dx = np.zeros_like(x)
        dx[i] = step
        J[:, i] = (np.asarray(f(x + dx)) - np.asarray(f(x - dx))) / (2 * step)
    return J


class StaticUAVModel:
    name = "static"
    angle_idx = (0, 1)      # which state entries are angles (need wrapping)

    def __init__(self, cfg):
        self.T = cfg.slot_T
        self.Q = np.diag(cfg.evolution_std_static() ** 2)   # eq. (27)

    def g(self, e, uav_vel=None):
        """eq. (11). uav_vel is ignored: a static UAV does not move."""
        th, ph, d, v, phv = e
        dlt = ph - phv                                   # phi^Delta_{n-1} = phi_{n-1} - phi^v_{n-1}
        return np.array([
            th + v * self.T * np.cos(dlt) * np.cos(th) / d,
            ph - v * self.T * np.sin(dlt) / np.sin(th) / d,
            d + v * self.T * np.cos(dlt) * np.sin(th),
            v,
            phv,
        ])

    def h(self, e):
        """eqs. (13)-(14): [theta, phi, d (= c tau/2), v sin(theta) cos(phi - phi_v) (= lambda mu/2)]."""
        th, ph, d, v, phv = e
        return np.array([th, ph, d, v * np.sin(th) * np.cos(ph - phv)])

    def angles(self, e):
        return e[0], e[1], e[2]

    def angle_cov(self, e, P):
        return P[:2, :2]                                  # Sigma^rad, eq. (36)

    def from_measurement(self, m, uav_pos):
        """State from a first measurement (no velocity info yet)."""
        return np.array([m[0], m[1], m[2], 0.0, 0.0])

    def to_global(self, e, uav_pos):
        th, ph, d, v, phv = e
        p = np.asarray(uav_pos) + d * np.array([np.sin(th) * np.cos(ph), np.sin(th) * np.sin(ph), np.cos(th)])
        return np.array([p[0], p[1], p[2], v, phv])

    def from_global(self, G, uav_pos):
        rel = G[:3] - np.asarray(uav_pos)
        d = np.linalg.norm(rel)
        return np.array([np.arccos(rel[2] / d), np.arctan2(rel[1], rel[0]), d, G[3], G[4]])


class MobileUAVModel:
    name = "mobile"
    angle_idx = ()

    def __init__(self, cfg):
        self.T = cfg.slot_T
        self.Q = np.diag(cfg.evolution_std_mobile() ** 2)

    def g(self, e, uav_vel=(0.0, 0.0)):
        """eq. (37): the user's own motion minus the UAV's motion during the slot."""
        x, y, z, v, phv = e
        vU, phU = uav_vel
        return np.array([
            x + v * self.T * np.cos(phv) - vU * self.T * np.cos(phU),
            y + v * self.T * np.sin(phv) - vU * self.T * np.sin(phU),
            z,
            v,
            phv,
        ])

    def h(self, e):
        """eq. (38). arctan is taken with the correct quadrant (atan2) so theta is in (90, 180) deg."""
        x, y, z, v, phv = e
        dU = np.sqrt(x * x + y * y + z * z)
        return np.array([np.arctan2(np.hypot(x, y), z), np.arctan2(y, x), dU,
                         v * (x / dU * np.cos(phv) + y / dU * np.sin(phv))])

    def angles(self, e):
        x, y, z = e[:3]
        return np.arctan2(np.hypot(x, y), z), np.arctan2(y, x), np.sqrt(x * x + y * y + z * z)

    def angle_cov(self, e, P):
        """eqs. (40)-(42): Sigma^Psi = J Sigma J^T with J = d(theta,phi)/d(x,y,z)."""
        J = numerical_jacobian(lambda p: np.array(self.angles(np.r_[p, e[3:]])[:2]), e[:3])
        return J @ P[:3, :3] @ J.T

    def from_measurement(self, m, uav_pos):
        th, ph, d = m[0], m[1], m[2]
        return np.array([d * np.sin(th) * np.cos(ph), d * np.sin(th) * np.sin(ph), d * np.cos(th), 0.0, 0.0])

    def to_global(self, e, uav_pos):
        p = np.asarray(uav_pos) + e[:3]
        return np.array([p[0], p[1], p[2], e[3], e[4]])

    def from_global(self, G, uav_pos):
        rel = G[:3] - np.asarray(uav_pos)
        return np.array([rel[0], rel[1], rel[2], G[3], G[4]])


def measurement_residual(m, m_pred):
    """Innovation m - h(e), with the azimuth difference wrapped."""
    r = np.asarray(m) - np.asarray(m_pred)
    r[1] = wrap_angle(r[1])
    return r

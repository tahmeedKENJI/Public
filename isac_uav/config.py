"""
Every number the simulation uses, in one place.

Each parameter is tagged with where it comes from:

    [Table III]   the paper's Table III (simulation parameters)
    [Sec. V]      the text at the start of Section V (Numerical Results)
    [Sec. X]      another section of the paper
    [ASSUMED]     NOT given in the paper; we picked a value and explain why.

If you want to know "is this replication faithful?", grep for ASSUMED: those
are the only places where we had to fill a gap.
"""
from dataclasses import dataclass, field, asdict, replace
import hashlib
import json

import numpy as np

C_LIGHT = 3e8  # speed of light (m/s)


def db2lin(x_db):
    return 10.0 ** (np.asarray(x_db) / 10.0)


def dbm2watt(x_dbm):
    return 10.0 ** ((np.asarray(x_dbm) - 30.0) / 10.0)


@dataclass(frozen=True)
class SimConfig:
    # ------------------------------------------------------------------ Table III
    P_tmax_dbm: float = 30.0      # [Table III] max transmit power of each UAV
    fc_ghz: float = 30.0          # [Table III] carrier frequency
    slot_T: float = 0.01          # [Table III] slot length Delta T (s)
    alpha_db: float = -61.9       # [Table III] comm. path loss at d0 = 1 m (eq. 5 gives 61.94 dB loss)
    beta_db: float = -61.9        # [Table III] radar path loss at d0 = 1 m
    noise_dbm: float = -83.0      # [Table III] AWGN sigma^2 (= sigma_C^2, Sec. V)
    mobile_uav_speed: float = 30.0  # [Table III] flight speed of mobile UAVs (m/s)

    # ------------------------------------------------------------------ Section V
    radius: float = 100.0         # [Sec. V] max sensing/communication radius (m), horizontal
    area: float = 240.0           # [Sec. V] users uniformly dropped in a 240 m x 240 m square
    h: float = 100.0              # [Sec. V] UAV height (m)
    static_uav_xy: tuple = ((50.0, 50.0), (50.0, -50.0), (-50.0, 50.0), (-50.0, -50.0))  # [Sec. V] UAVs 1-4
    mobile_uav_xy: tuple = ((150.0, 0.0), (-150.0, 0.0))  # [Sec. V] UAVs 5, 6
    bandwidth: float = 500e6      # [Sec. V] B_bw
    Mx: int = 6                   # [Sec. V] UPA rows    (Mt = Mr = 6 x 6)
    My: int = 6                   # [Sec. V] UPA columns
    spacing_over_lambda: float = 0.5  # [Sec. V] Delta d = lambda / 2
    # evolution-noise standard deviations [Sec. V]
    sigma_theta_deg: float = 0.02
    sigma_phi_deg: float = 0.02
    sigma_phiv_deg: float = 0.02
    sigma_d: float = 0.02
    sigma_v: float = 0.025
    sigma_xU: float = 0.025
    sigma_yU: float = 0.025
    sigma_zU: float = 0.01
    frame_len: int = 10           # [Sec. V] N_L slots per ISAC frame
    K_max: int = 4                # [Sec. V-B] max users per UAV (default in most figures)
    n_users: int = 16             # [Sec. V-B] number of users (Figs. 3, 5, 6, 8)
    confidence: float = 0.99      # [Sec. II-B4] beam-coverage confidence level
    coverage_res_deg: float = 0.5  # [Sec. III] angular resolution of the coverage set O_{u,k}
    path_loss_eta: float = 1.0    # [Sec. II-A] eta in eq. (5)

    # ------------------------------------------------------------------ ASSUMED
    # N_sam in eq. (19). The paper never states it. We calibrated it so that the
    # 99 % confidence ellipse after the first omnidirectional slot has a semi-axis
    # of ~0.1 rad for the Fig. 7 geometry, which is what Fig. 7(a) shows.
    n_sam: int = 256              # [ASSUMED]
    # ADC sample rate f_s in eq. (24). Not given; we take Nyquist for complex
    # baseband at the stated bandwidth.
    fs: float = 500e6             # [ASSUMED]
    # Minimum rate Gamma_{u,k} in (45d). Not given. 1 bps/Hz is a mild QoS floor.
    qos_gamma: float = 1.0        # [ASSUMED]
    # B_k in (45h): "as small as possible under the premise of being solvable".
    # We try these values (as multiples of Mt) in increasing order and keep the
    # first one for which the problem is feasible. B_k tr(W) is the largest gain
    # drop allowed inside the coverage ellipse (relative to the predicted direction).
    # B = 0 is deliberately NOT on the ladder: it is always feasible (W ~ I is flat),
    # but it forces the predicted direction to be a gain *minimum*; we measured that
    # this costs ~6 dB of beam gain even for sub-degree ellipses, which contradicts
    # Fig. 9(b). With B >= 0.02 Mt beams are near-ideal once the ellipse is small and
    # visibly widened when it is large, which is the behaviour the paper describes.
    B_ladder: tuple = (0.02, 0.05, 0.1, 0.2, 0.5, 1.0)  # [ASSUMED values; rule from Sec. III]
    # Users' speed (Sec. V-B says "randomly assigned a speed and direction").
    user_speed_range: tuple = (5.0, 30.0)  # [ASSUMED] m/s
    # Fraction of users the static UAVs have "vague sensing data" about in slot 1 (Sec. II-A).
    prior_info_fraction: float = 0.5  # [ASSUMED]
    # SCA (Alg. 1, lines 2-5)
    sca_eps1: float = 2e-2        # [ASSUMED] relative ||W^(l) - W^(l-1)||_F threshold (SCS noise floor ~1e-2)
    sca_lmax: int = 3             # [ASSUMED]
    # IRM (Alg. 1, lines 7-11)
    irm_eps2: float = 5e-3        # [ASSUMED] threshold on r / tr(W) (relative, scale-free)
    irm_qmax: int = 5             # [ASSUMED]
    irm_w: float = 10.0           # [ASSUMED] weight coefficient w (penalty is w^q r)
    # Coalition game (Alg. 2)
    coalition_eps3: float = 1e-3  # [ASSUMED] bps/Hz
    # Feedback-based benchmark [27] (Sec. V-A / V-C): pilots take 1/10 of a slot and
    # the per-slot sensing gain is 1/10 of the proposed scheme's.
    feedback_rate_factor: float = 0.9   # [Sec. V-A]
    feedback_sensing_gain: float = 0.1  # [Sec. V-C]
    # EKF initialisation (slot 2), not specified in the paper.
    init_sigma_v: float = 5.0     # [ASSUMED] m/s
    max_user_speed: float = 40.0  # [ASSUMED] clip for the Doppler-based speed initialisation
    # Numerical safety floors on measurement std (range in m, radial velocity in m/s).
    # The CRLBs (23)-(24) are ~1e-5 m, which makes the EKF numerically stiff.
    min_sigma_range: float = 1e-3  # [ASSUMED]
    min_sigma_vr: float = 1e-3     # [ASSUMED]
    max_coverage_points: int = 700  # [ASSUMED] if an ellipse is huge we coarsen the 0.5 deg grid
    # Convex solver [IMPLEMENTATION] (the paper uses CVX in MATLAB; we use CVXPY + SCS)
    solver: str = "SCS"
    solver_eps: float = 1e-4

    # ------------------------------------------------------------------ derived
    @property
    def M(self):
        return self.Mx * self.My

    @property
    def wavelength(self):
        return C_LIGHT / (self.fc_ghz * 1e9)

    @property
    def P_tmax(self):
        return float(dbm2watt(self.P_tmax_dbm))

    @property
    def alpha(self):
        return float(db2lin(self.alpha_db))

    @property
    def beta(self):
        return float(db2lin(self.beta_db))

    @property
    def noise(self):
        return float(dbm2watt(self.noise_dbm))

    def evolution_std_static(self):
        """Std of (eta_theta, eta_phi, eta_d, eta_v, eta_phiv) -> Q_s in eq. (27)."""
        return np.array([np.deg2rad(self.sigma_theta_deg), np.deg2rad(self.sigma_phi_deg),
                         self.sigma_d, self.sigma_v, np.deg2rad(self.sigma_phiv_deg)])

    def evolution_std_mobile(self):
        """Std of (eta_xU, eta_yU, eta_zU, eta_v, eta_phiv) for eq. (37)."""
        return np.array([self.sigma_xU, self.sigma_yU, self.sigma_zU, self.sigma_v,
                         np.deg2rad(self.sigma_phiv_deg)])

    def with_(self, **kw):
        return replace(self, **kw)

    def key(self):
        """Short hash used to name cached results."""
        return hashlib.md5(json.dumps(asdict(self), sort_keys=True, default=str).encode()).hexdigest()[:10]

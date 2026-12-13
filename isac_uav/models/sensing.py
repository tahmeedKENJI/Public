"""
Sensing model, Sec. II-B-2.

    reflection coefficient  g = sqrt(beta) d^-2                       (after eq. 12)
    SNR0 (omni)             p |g|^2 / sigma^2                          (before eq. 15)
    SNR0 (directional)      |g|^2 sum_i |a^H w_i|^2 / sigma^2          eq. (15)
    SNR1                    SNR0 |b^H(est) b(true)|^2 / Mr             eq. (17)
    CRLB of spatial freqs   6 / (N_sam^2 Mr SNR0)                      eq. (19)
    angle covariance        J C J^T                                    eqs. (20)-(22)
    delay / Doppler CRLB                                               eqs. (23)-(24)

Measurement vector m = [theta_hat, phi_hat, tau_hat, mu_hat] (eqs. 13-14). For
numerical conditioning the code carries tau and mu as range r = c tau / 2 and
radial velocity v_r = lambda mu / 2. That is a fixed linear rescaling, so it
changes nothing about the estimator, only the units (seconds ~1e-7 vs metres).
"""
import numpy as np

from ..config import C_LIGHT


def reflection_coeff(beta, d):
    return np.sqrt(beta) / d ** 2


def snr0_omni(p, g, noise):
    return p * np.abs(g) ** 2 / noise


def snr0_directional(upa, g, theta, phi, W_vecs, noise):
    """eq. (15): the echo of user k collects the power of *all* beams of its UAV."""
    if W_vecs is None or len(W_vecs) == 0:
        return 0.0
    return np.abs(g) ** 2 * np.sum(upa.gain(np.asarray(W_vecs).T, theta, phi)) / noise


def snr1(upa_rx, snr0, theta_est, phi_est, theta, phi):
    """eq. (17): receive beamformer steered at the *estimated* (here: predicted) angles."""
    b_est = upa_rx.steering(theta_est, phi_est)
    b = upa_rx.steering(theta, phi)
    return snr0 * np.abs(b_est.conj() @ b) ** 2 / upa_rx.M


def crlb_angles(theta, phi, n_sam, Mr, snr0):
    """
    eqs. (19)-(22). C = 6/(N^2 Mr SNR0) is the CRLB of a_sf and b_sf (eq. 19).
    Linearising (20) around the true angles gives the 2x2 covariance (21).
    Because the user is *below* the array, theta = pi - arcsin(sqrt(a^2+b^2)/pi);
    the sign flip does not change the variances.
    """
    C = 6.0 / (n_sam ** 2 * Mr * snr0)
    a = np.pi * np.sin(theta) * np.cos(phi)
    b = np.pi * np.sin(theta) * np.sin(phi)
    rho = np.hypot(a, b)
    root = np.sqrt(max(np.pi ** 2 - rho ** 2, 1e-12))
    J = np.array([[-a / (rho * root), -b / (rho * root)],       # d theta / d(a, b)
                  [-b / rho ** 2, a / rho ** 2]])               # d phi   / d(a, b)
    return J @ (C * np.eye(2)) @ J.T                            # eq. (21)


def crlb_delay(bandwidth, chi):
    return 3.0 / (2 * np.pi ** 2 * bandwidth ** 2 * chi)       # eq. (23)


def crlb_doppler(slot_T, fs, chi):
    return 1.0 / ((2 * np.pi) ** 2 * slot_T ** 2 * fs * chi)    # eq. (24)


def measurement_covariance(cfg, theta, phi, snr0_val, snr1_val):
    """
    Q_m of eq. (28) in scaled units [theta, phi, range, radial velocity].
    chi = SNR1 * Delta T * B_bw is the matched-filter output SNR (Sec. II-B-2).
    """
    chi = snr1_val * cfg.slot_T * cfg.bandwidth
    R = np.zeros((4, 4))
    R[:2, :2] = crlb_angles(theta, phi, cfg.n_sam, cfg.M, snr0_val)
    var_r = (C_LIGHT / 2) ** 2 * crlb_delay(cfg.bandwidth, chi)
    var_vr = (cfg.wavelength / 2) ** 2 * crlb_doppler(cfg.slot_T, cfg.fs, chi)
    R[2, 2] = max(var_r, cfg.min_sigma_range ** 2)
    R[3, 3] = max(var_vr, cfg.min_sigma_vr ** 2)
    return R


def true_measurement(theta, phi, d, v, phiv):
    """Noise-free m = h(e) of eqs. (13)-(14) in scaled units (radial velocity = lambda*mu/2)."""
    return np.array([theta, phi, d, v * np.sin(theta) * np.cos(phi - phiv)])


def draw_measurement(rng, m_true, R):
    return m_true + rng.multivariate_normal(np.zeros(len(m_true)), R)

"""
Communication model, Sec. II-A-1 and Sec. III.

    eq. (4)/(43)  LoS channel h = sqrt(alpha)/d * exp(j 2 pi d / lambda) * a(theta, phi)
    eq. (5)       path loss alpha at d0 = 1 m
    eq. (8)       SINR with the omnidirectional ISAC signal
    eq. (9)       SINR with directional beams
    eq. (10)/(44) achievable rate
"""
import numpy as np


def path_loss_db(fc_ghz, d_m, eta=1.0):
    """eq. (5): alpha(dB) = 32.4 + 20 lg f_c(MHz) + 20*eta lg d(km). Returned as a *loss* in dB.
    At d = 1 m and 30 GHz this gives 61.94 dB, i.e. Table III's alpha = -61.9 dB gain."""
    return 32.4 + 20 * np.log10(fc_ghz * 1e3) + 20 * eta * np.log10(d_m / 1e3)


def los_channel(upa, alpha, wavelength, theta, phi, d):
    """eq. (4) with true angles, or eq. (43) with predicted angles/distance."""
    return np.sqrt(alpha) / d * np.exp(1j * 2 * np.pi / wavelength * d) * upa.steering(theta, phi)


def omni_sinr(alpha, p_u, d, K_u, noise):
    """
    eq. (8). The paper writes alpha_0^2; since h carries sqrt(alpha) we read
    alpha_0^2 = alpha. Each of the K_u loaded users receives p_u / K_u of the
    power and the remaining (K_u - 1) streams act as interference.
    """
    sig = alpha * p_u * d ** -2.0 / K_u
    return sig / (alpha * p_u * (K_u - 1) * d ** -2.0 / K_u + noise)


def directional_sinr(H, W_vecs, noise):
    """
    eq. (9) for all users of one UAV.
    H      : (K, M) channel vectors h_k (rows), only loaded users.
    W_vecs : (K, M) beamforming vectors w_k (rows), same order.
    Interference only comes from beams of the same UAV: UAVs use FDMA (Sec. II-A).
    """
    G = np.abs(H.conj() @ W_vecs.T) ** 2        # G[k, i] = |h_k^H w_i|^2
    sig = np.diag(G)
    interf = G.sum(axis=1) - sig
    return sig / (interf + noise)


def rate(sinr):
    """eq. (10)/(44) per user: log2(1 + SINR)."""
    return np.log2(1.0 + np.asarray(sinr))

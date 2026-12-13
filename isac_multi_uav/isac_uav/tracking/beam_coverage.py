"""
Beam coverage control, Sec. II-B-4 and II-C-3.

The prediction error Psi = [d_theta, d_phi] ~ N(0, Sigma^rad) (eq. 36). Its confidence
region at level p is the ellipse  Psi^T Sigma^-1 Psi <= chi2_2(p)  (chi2_2(0.99) = 9.21,
which is where the paper's "2 sqrt(9.21 lambda_i)" axes come from).

The coverage set O_{u,k} used in constraint (45h) is the grid of directions inside that
ellipse at 0.5 deg resolution (Sec. III).
"""
import numpy as np
from scipy.stats import chi2


def chi2_quantile(confidence):
    return chi2.ppf(confidence, df=2)


def ellipse_params(Sigma, confidence=0.99):
    """Semi-axes (major, minor) sqrt(k lambda_i) and the tilt angle of the major axis
    phi = arctan(nu_1(phi) / nu_1(theta)), as in Sec. II-B-4."""
    k = chi2_quantile(confidence)
    lam, vec = np.linalg.eigh(Sigma)
    order = np.argsort(lam)[::-1]
    lam, vec = lam[order], vec[:, order]
    return np.sqrt(k * np.maximum(lam, 0)), np.arctan2(vec[1, 0], vec[0, 0])


def ellipse_curve(Sigma, confidence=0.99, n=200):
    """Points (d_theta, d_phi) on the ellipse boundary, for plotting Fig. 7."""
    k = chi2_quantile(confidence)
    t = np.linspace(0, 2 * np.pi, n)
    L = np.linalg.cholesky(Sigma + 1e-18 * np.eye(2))
    return (np.sqrt(k) * L @ np.vstack([np.cos(t), np.sin(t)])).T


def coverage_points(theta_c, phi_c, Sigma, confidence=0.99, res_deg=0.5, max_points=700):
    """
    O_{u,k}: directions o = (theta, phi) on a res_deg grid inside the confidence ellipse,
    centred on the predicted direction. The centre itself is always included.
    If the ellipse is so large that the grid would exceed max_points, the grid is
    coarsened (documented assumption, only matters for users we know almost nothing about).
    """
    k = chi2_quantile(confidence)
    Sinv = np.linalg.inv(Sigma + 1e-18 * np.eye(2))
    half = np.sqrt(k * np.diag(Sigma))
    res = np.deg2rad(res_deg)
    while True:
        nt, npph = int(half[0] // res), int(half[1] // res)
        if (2 * nt + 1) * (2 * npph + 1) * np.pi / 4 <= max_points:
            break
        res *= 1.25
    dt, dp = np.meshgrid(np.arange(-nt, nt + 1) * res, np.arange(-npph, npph + 1) * res, indexing="ij")
    D = np.stack([dt.ravel(), dp.ravel()], axis=1)
    inside = np.einsum("pi,ij,pj->p", D, Sinv, D) <= k
    D = D[inside]
    if not np.any(np.all(D == 0, axis=1)):
        D = np.vstack([[0.0, 0.0], D])
    return theta_c + D[:, 0], phi_c + D[:, 1]

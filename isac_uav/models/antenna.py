"""
Uniform planar array (UPA) steering vector, eq. (6), and helpers built on it.

Angle convention (Fig. 2): theta is the elevation measured from the +z axis
(so a ground user seen from a UAV has theta in (90 deg, 180 deg)), phi is the
azimuth measured from the +x axis.
"""
import numpy as np
import scipy.sparse as sp


class UPA:
    def __init__(self, Mx, My, spacing_over_lambda=0.5):
        self.Mx, self.My = int(Mx), int(My)
        self.M = self.Mx * self.My
        # 2*pi*Delta_d/lambda; equals pi for half-wavelength spacing
        self.kd = 2.0 * np.pi * spacing_over_lambda
        # element (mx, my) sits at position index mx*My + my. This ordering is
        # exactly what np.kron(a_x, a_y) produces, i.e. the Kronecker product in (6).
        self.mx = np.repeat(np.arange(self.Mx), self.My)
        self.my = np.tile(np.arange(self.My), self.Mx)
        self._build_lags()

    # ------------------------------------------------------------------ eq. (6)
    def steering(self, theta, phi):
        """a(theta, phi) in C^{M}. Accepts scalars or arrays (returns shape (..., M))."""
        theta = np.asarray(theta, dtype=float)[..., None]
        phi = np.asarray(phi, dtype=float)[..., None]
        u = np.sin(theta) * np.cos(phi)   # the x-direction spatial frequency / pi, eq. (18)
        v = np.sin(theta) * np.sin(phi)   # the y-direction spatial frequency / pi
        return np.exp(-1j * self.kd * (self.mx * u + self.my * v))

    def gain(self, w, theta, phi):
        """|a^H(theta,phi) w|^2 : beam gain of a beamforming vector w."""
        a = self.steering(theta, phi)
        return np.abs(a.conj() @ w) ** 2

    # ------------------------------------------- fast form of a^H W a  (for (45h))
    def _build_lags(self):
        """
        a^H W a = sum_{i,j} conj(a_i) W_ij a_j, and conj(a_i) a_j only depends on the
        index *difference* (mx_j - mx_i, my_j - my_i). So a^H W a is a weighted sum of
        the (2Mx-1)(2My-1) "lag sums" of W. This is an exact identity; it lets the
        hundreds of beam-coverage constraints (45h) be written over 121 numbers
        instead of 1296 (for 6x6), which makes the convex solver ~20x lighter.
        """
        lags = [(dx, dy) for dx in range(-self.Mx + 1, self.Mx) for dy in range(-self.My + 1, self.My)]
        self.lags = np.array(lags)
        index = {l: n for n, l in enumerate(lags)}
        rows, cols = [], []
        for i in range(self.M):
            for j in range(self.M):
                rows.append(index[(self.mx[j] - self.mx[i], self.my[j] - self.my[i])])
                cols.append(i * self.M + j)          # row-major vec(W)
        self.lag_op = sp.csr_matrix((np.ones(len(rows)), (rows, cols)), shape=(len(lags), self.M ** 2))

    def lag_phasors(self, theta, phi):
        """Rows E such that a^H(theta,phi) W a(theta,phi) = E @ (lag_op @ vec(W))."""
        theta = np.atleast_1d(theta).astype(float)[:, None]
        phi = np.atleast_1d(phi).astype(float)[:, None]
        u = np.sin(theta) * np.cos(phi)
        v = np.sin(theta) * np.sin(phi)
        return np.exp(-1j * self.kd * (self.lags[:, 0] * u + self.lags[:, 1] * v))

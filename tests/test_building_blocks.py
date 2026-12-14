"""
Fast checks of the building blocks (run: `python -m pytest tests` from the repository root).
Each test pins one claim the code makes about an equation of the paper.
"""
import os
import sys

import numpy as np
import pytest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from isac_uav.config import SimConfig
from isac_uav.models.antenna import UPA
from isac_uav.models.channel import path_loss_db, directional_sinr, omni_sinr
from isac_uav.models.geometry import relative_spherical
from isac_uav.models import sensing as S
from isac_uav.tracking.evolution import StaticUAVModel, MobileUAVModel
from isac_uav.tracking.beam_coverage import coverage_points, ellipse_params, chi2_quantile
from isac_uav.optimization.coalition import water_filling, initial_preference
from isac_uav.optimization.direction import fermat_point

cfg = SimConfig()
upa = UPA(6, 6)


def test_steering_is_kronecker_product_eq6():
    th, ph = 2.3, 1.0
    ax = np.exp(-1j * np.pi * np.arange(6) * np.sin(th) * np.cos(ph))
    ay = np.exp(-1j * np.pi * np.arange(6) * np.sin(th) * np.sin(ph))
    assert np.allclose(upa.steering(th, ph), np.kron(ax, ay))


def test_lag_identity_for_coverage_constraint():
    rng = np.random.default_rng(0)
    A = rng.normal(size=(36, 36)) + 1j * rng.normal(size=(36, 36))
    W = A @ A.conj().T
    for th, ph in [(2.3, 1.0), (2.9, -2.0), (1.7, 0.3)]:
        a = upa.steering(th, ph)
        fast = (upa.lag_phasors(th, ph) @ (upa.lag_op @ W.ravel()))[0]
        assert np.isclose(a.conj() @ W @ a, fast)


def test_path_loss_matches_table_iii():
    assert abs(path_loss_db(30.0, 1.0) - 61.9) < 0.05     # alpha = -61.9 dB at d0 = 1 m


def test_sinr_single_user_is_snr():
    h = upa.steering(2.5, 0.4)[None, :]
    w = upa.steering(2.5, 0.4)[None, :] / 6
    assert np.isclose(directional_sinr(h, w, 1.0)[0], 36.0)
    assert np.isclose(omni_sinr(1.0, 1.0, 1.0, 1, 0.5), 2.0)


def test_static_evolution_model_matches_straight_line_motion():
    uav = np.array([0, 0, 100.0])
    user = np.array([45, 45 * np.sqrt(3), 0.0])
    v, phv = 30.0, np.pi / 4
    th, ph, d = relative_spherical(uav, user)
    e = np.array([th, ph, d, v, phv])
    m = StaticUAVModel(cfg)
    for _ in range(50):
        e = m.g(e)
    truth = relative_spherical(uav, user + 50 * cfg.slot_T * v * np.array([np.cos(phv), np.sin(phv), 0]))
    # eq. (11) is a first-order (Euler) model: over 50 slots (15 m of motion) it drifts by
    # millimetres. The paper absorbs this into the evolution noise eta.
    assert np.allclose(e[:2], truth[:2], atol=1e-3)     # angles within 0.06 deg
    assert abs(e[2] - truth[2]) < 0.05                  # distance within 5 cm


def test_mobile_model_measurement_matches_static_model():
    uav = np.array([10, -20, 100.0])
    user = np.array([60, 30, 0.0])
    v, phv = 12.0, 0.7
    th, ph, d = relative_spherical(uav, user)
    ms, mm = StaticUAVModel(cfg), MobileUAVModel(cfg)
    e_s = np.array([th, ph, d, v, phv])
    e_m = mm.from_global(ms.to_global(e_s, uav), uav)
    assert np.allclose(ms.h(e_s), mm.h(e_m))


def test_crlb_calibration_reproduces_fig7_slot1():
    th, ph, d = relative_spherical([0, 0, 100.0], [45, 45 * np.sqrt(3), 0.0])
    assert abs(np.rad2deg(th) - 138.0) < 0.1                # the Fig. 9 user
    s0 = S.snr0_omni(cfg.P_tmax, S.reflection_coeff(cfg.beta, d), cfg.noise)
    R = S.measurement_covariance(cfg, th, ph, s0, S.snr1(upa, s0, th, ph, th, ph))
    axes = ellipse_params(R[:2, :2], 0.99)[0]
    assert 0.08 < axes[1] <= axes[0] < 0.14                # Fig. 7(a), n = 1: ~0.1 rad


def test_chi2_constant():
    assert abs(chi2_quantile(0.99) - 9.21) < 0.01


def test_coverage_points_inside_ellipse_and_include_centre():
    Sig = np.diag([0.02, 0.01]) ** 2
    t, p = coverage_points(2.4, 1.0, Sig, 0.99, 0.5)
    D = np.c_[t - 2.4, p - 1.0]
    assert np.any(np.all(np.isclose(D, 0), axis=1))
    assert np.all(np.einsum("pi,ij,pj->p", D, np.linalg.inv(Sig), D) <= 9.2104)


def test_water_filling_sums_to_power():
    p = water_filling([10, 1, 0.01], 1.0)
    assert np.isclose(p.sum(), 1.0) and p[2] == 0


def test_fermat_point_of_right_triangle():
    assert np.allclose(fermat_point(np.array([[0, 0], [1, 0], [0, 1.0]])), [0.2113, 0.2113], atol=1e-3)


def test_initial_preference_respects_kmax_and_radius():
    rng = np.random.default_rng(1)
    users = np.c_[rng.uniform(-120, 120, (16, 2)), np.zeros(16)]
    uavs = np.array([[x, y, 100.0] for x, y in cfg.static_uav_xy])
    a = initial_preference(users, uavs, np.ones(4, bool), 4, 100.0)
    assert np.all(np.bincount(a[a >= 0], minlength=4) <= 4)
    for k, u in enumerate(a):
        if u >= 0:
            assert np.linalg.norm(users[k, :2] - uavs[u, :2]) <= 100.0


@pytest.mark.slow
def test_sca_irm_returns_rank_one_feasible_beams():
    from isac_uav.models.channel import los_channel
    from isac_uav.optimization.sca_irm import sca_irm
    from isac_uav.simulation.o2d import solver_settings
    uav = np.array([50, 50, 100.0])
    users = np.array([[80, 90, 0], [20, 40, 0.0]])
    th, ph, d = relative_spherical(uav, users)
    H, cov, st = [], [], []
    for k in range(2):
        h = los_channel(upa, cfg.alpha, cfg.wavelength, th[k], ph[k], d[k]) / np.sqrt(cfg.noise)
        H.append(np.outer(h, h.conj()))
        t, p = coverage_points(th[k], ph[k], np.eye(2) * 0.006 ** 2)
        cov.append((upa.lag_phasors(t, p), upa.lag_phasors(th[k], ph[k])[0], upa.steering(t, p), upa.steering(th[k], ph[k])))
        st.append(upa.steering(th[k], ph[k]))
    out = sca_irm(dict(H=H, coverage=cov, lag_op=upa.lag_op, P_max=1.0, gamma=1.0, B_values=[0.72], steer=st,
                       cfg=solver_settings(cfg)))
    assert np.sum(np.abs(out["w"]) ** 2) <= 1.01                       # (45a)
    assert max(out["info"]["rank1_ratio"]) < 0.01                      # rank one (45c)

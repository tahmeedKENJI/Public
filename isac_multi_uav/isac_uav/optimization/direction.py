"""
Direction planning of mobile UAVs, Sec. IV-C.

"Mobile UAVs prioritize users that are excluded from the network because of exceeding the
load limit of their nearest UAVs. If all detected users are integrated into the network,
the mobile UAV then seeks the Fermat point within its coalition."

The Fermat point (geometric median) minimises the sum of distances to a set of points. The
paper finds it with MATLAB's fminsearch, i.e. the Nelder-Mead simplex method; scipy's
Nelder-Mead is the same algorithm.
"""
import numpy as np
from scipy.optimize import minimize


def fermat_point(points):
    pts = np.asarray(points, float)[:, :2]
    if len(pts) == 1:
        return pts[0]
    f = lambda x: np.sum(np.linalg.norm(pts - x, axis=1))
    return minimize(f, pts.mean(axis=0), method="Nelder-Mead", options={"xatol": 1e-3, "fatol": 1e-6}).x


def plan_targets(mobile_ids, uav_pos, assign, user_pos_est, detected):
    """
    Returns {u: target (x, y) or None}. Unconnected detected users are split among the mobile
    UAVs by proximity; a mobile UAV with no such user heads to the Fermat point of its own
    coalition; with neither, it hovers (None).
    """
    targets = {}
    unconnected = [k for k in range(len(assign)) if detected[k] and assign[k] < 0]
    groups = {u: [] for u in mobile_ids}
    for k in unconnected:
        u = min(mobile_ids, key=lambda m: np.linalg.norm(uav_pos[m][:2] - user_pos_est[k][:2]))
        groups[u].append(k)
    for u in mobile_ids:
        if groups[u]:
            targets[u] = fermat_point(user_pos_est[groups[u]])
        else:
            own = [k for k in range(len(assign)) if assign[k] == u]
            targets[u] = fermat_point(user_pos_est[own]) if own else None
    return targets


def step_toward(pos, target, speed, T):
    """Move at constant speed toward target for one slot. Returns (new_pos, (v, heading))."""
    pos = np.array(pos, float)
    if target is None:
        return pos, (0.0, 0.0)
    delta = np.asarray(target)[:2] - pos[:2]
    dist = np.linalg.norm(delta)
    if dist < 1e-9:
        return pos, (0.0, 0.0)
    heading = np.arctan2(delta[1], delta[0])
    step = min(speed * T, dist)
    pos[:2] += step * np.array([np.cos(heading), np.sin(heading)])
    return pos, (step / T, heading)

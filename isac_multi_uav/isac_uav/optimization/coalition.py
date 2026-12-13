"""
Load optimisation, Sec. IV-B.

initial_preference : "Each user selects the nearest UAV first. Then, the user who is farther
                     away from the UAV that exceeds K_max selects another UAV or exits the
                     network based on the distance and load from other UAVs."
coalition_game     : Algorithm 2. User k moves from coalition A_i to A_j when the
                     utilitarian condition (57) holds:
                         R_i(A_i \\ {k}) + R_j(A_j U {k}) > R_i(A_i) + R_j(A_j)
                     R_u(A_u) (eq. 56) is evaluated with the "simplified beam design" the
                     paper mentions: steering beams toward predicted directions with
                     water-filling power allocation [27], not the full SCA-IRM (that would
                     be run thousands of times per slot).

A load matrix is stored as an int array `assign` of length K: assign[k] = serving UAV, or -1.
The U x K indicator matrix P of eq. (1) is `to_matrix(assign, U)`.
"""
import numpy as np

from ..models.channel import directional_sinr, rate
from ..models.geometry import relative_spherical, horizontal_distance


def to_matrix(assign, U):
    P = np.zeros((U, len(assign)), dtype=int)
    for k, u in enumerate(assign):
        if u >= 0:
            P[u, k] = 1
    return P


def water_filling(gains, P_total):
    """Maximise sum log(1 + g_k p_k) s.t. sum p_k = P_total (noise normalised to 1)."""
    g = np.asarray(gains, float)
    order = np.argsort(g)[::-1]
    inv = 1.0 / g[order]
    p = np.zeros_like(g)
    for n in range(len(g), 0, -1):
        mu = (P_total + inv[:n].sum()) / n
        if mu - inv[n - 1] > 0:
            p[order[:n]] = mu - inv[:n]
            break
    return p


def coalition_rate(uav_pos, user_pos, upa, cfg):
    """R_u^total(A_u) of eq. (56), with steering beams + water-filling, on predicted positions."""
    if len(user_pos) == 0:
        return 0.0
    th, ph, d = relative_spherical(uav_pos, np.asarray(user_pos))
    A = upa.steering(th, ph) / np.sqrt(upa.M)                              # (K, M) unit-norm beams
    H = (np.sqrt(cfg.alpha) / d * np.exp(2j * np.pi * d / cfg.wavelength))[:, None] \
        * upa.steering(th, ph) / np.sqrt(cfg.noise)                        # eq. (43), noise-normalised
    gains = np.abs(np.sum(H.conj() * A, axis=1)) ** 2
    p = water_filling(gains, cfg.P_tmax)
    W = A * np.sqrt(p)[:, None]
    return float(np.sum(rate(directional_sinr(H, W, 1.0))))


def initial_preference(user_pos, uav_pos, active, K_max, radius):
    """Nearest-UAV association with the K_max overflow rule. Returns assign (len K)."""
    K = len(user_pos)
    dist = np.array([[horizontal_distance(uav_pos[u], user_pos[k]) for u in range(len(uav_pos))]
                     for k in range(K)])
    allowed = (dist <= radius) & np.asarray(active)[None, :]
    excluded = np.zeros_like(allowed)
    assign = -np.ones(K, dtype=int)

    def best(k):
        cand = np.where(allowed[k] & ~excluded[k])[0]
        return cand[np.argmin(dist[k, cand])] if len(cand) else -1

    for k in range(K):
        assign[k] = best(k)
    while True:
        loads = np.bincount(assign[assign >= 0], minlength=len(uav_pos))
        over = np.where(loads > K_max)[0]
        if len(over) == 0:
            return assign
        u = over[0]
        members = np.where(assign == u)[0]
        k = members[np.argmax(dist[members, u])]            # the farthest user leaves
        excluded[k, u] = True
        cand = [v for v in np.where(allowed[k] & ~excluded[k])[0] if loads[v] < K_max]
        assign[k] = min(cand, key=lambda v: dist[k, v]) if cand else -1


def coalition_game(assign, user_pos, uav_pos, active, K_max, radius, upa, cfg, rng=None, max_rounds=50):
    """Algorithm 2. Returns the stable assignment and the history of total rate."""
    assign = np.array(assign, dtype=int)
    U = len(uav_pos)
    user_pos = np.asarray(user_pos)

    def R(u, members):
        return coalition_rate(uav_pos[u], user_pos[members], upa, cfg) if u >= 0 else 0.0

    members = {u: list(np.where(assign == u)[0]) for u in range(U)}
    R_cur = {u: R(u, members[u]) for u in range(U)}           # line 1
    history = [sum(R_cur.values())]
    order = np.arange(len(assign))
    for _ in range(max_rounds):                               # line 2: repeat
        if rng is not None:
            rng.shuffle(order)
        for k in order:
            i = assign[k]
            best_gain, best = 1e-9, None
            R_i_minus = R(i, [m for m in members[i] if m != k]) if i >= 0 else 0.0
            for j in range(U):
                if j == i or not active[j] or len(members[j]) >= K_max:
                    continue
                if horizontal_distance(uav_pos[j], user_pos[k]) > radius:
                    continue
                R_j_plus = R(j, members[j] + [k])
                gain = R_i_minus + R_j_plus - (R_cur[i] if i >= 0 else 0.0) - R_cur[j]   # eq. (57)
                if gain > best_gain:
                    best_gain, best = gain, (j, R_j_plus)
            if best is not None:                              # line 3: transfer user k
                j, R_j_plus = best
                if i >= 0:
                    members[i].remove(k)
                    R_cur[i] = R_i_minus
                members[j].append(k)
                R_cur[j] = R_j_plus
                assign[k] = j                                 # line 4: update P
        history.append(sum(R_cur.values()))                   # line 5
        if history[-1] - history[-2] < cfg.coalition_eps3:    # line 6
            break
    return assign, history

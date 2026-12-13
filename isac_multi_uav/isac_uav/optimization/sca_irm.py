"""
Algorithm 1: improved SCA-IRM beam optimisation for ONE UAV (Sec. IV-A).

The UAVs do not interfere with each other (FDMA), so problem (46) splits into one
independent problem per UAV. The paper runs those in parallel; so do we (see
simulation/parallel.py). This file solves the problem of a single UAV u.

Notation (UAV index u dropped):
    H_k = h_k h_k^H / sigma_C^2    predicted channel (eq. 43), normalised so noise power = 1
    T_ki = tr(H_k W_i)            received power at user k from the beam of user i

Stage 1 - SCA (eqs. 47-51). The rate (48) is a difference of two logs. The first
    log is concave and kept; the second is replaced by its first-order Taylor bound
    at W^(l) (eq. 49). Note X_k^(l) in eq. (50) is just H_k scaled by
        s_k = log2(e) / (sum_{i!=k} T_ki^(l) + 1),
    so each linearised term is s_k * sum_{i!=k} T_ki. Problem (51) is convex.

Stage 2 - IRM (eqs. 52-55). Starting from the SCA solution W*, each user's matrix
    is pushed to rank one: for user c solve (54), which adds the LMI
        r I - V^H M_c V >= 0         (V = eigenvectors of the M-1 smallest eigenvalues)
    and penalises r with a growing weight w^q. r -> 0 means M_c is rank one.
    The K per-user problems are independent (Appendix), as in the paper.

Constraints carried through both stages:
    (45a) sum_k tr(W_k) <= P_Tmax                     (45b) W_k Hermitian PSD
    (45d) rate_k >= Gamma                             (45h) beam coverage over O_{u,k}

Deviations from the printed equations, all small and listed in the README:
  * (54) prints "+ w^q r^(q)" in a maximisation. That would *reward* r; we use "- w^q r",
    which is what IRM requires and what the text describes ("r approaches 0").
  * (54e) prints V^T; for complex matrices the correct operation is V^H.
  * (55) linearises at W^(l*-1); we linearise at the final SCA iterate W^(l*). The two
    differ by less than the SCA stopping threshold eps1.
  * r is normalised by tr(W_c) so that eps2 and w are scale-free.
"""
import time
import warnings

import numpy as np
import cvxpy as cp

LOG2E = np.log2(np.e)


def _tr(Hk, W):
    """tr(H_k W) for Hermitian H_k: sum_ij conj(H_ij) W_ij (real-valued)."""
    return cp.real(cp.sum(cp.multiply(np.conj(Hk), W)))


def _solve(prob, cfg):
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        try:
            prob.solve(solver=cfg["solver"], eps_abs=cfg["solver_eps"], eps_rel=cfg["solver_eps"],
                       warm_start=True)
        except cp.error.SolverError:
            return "solver_error"
    return prob.status


def _ok(status):
    return status in ("optimal", "optimal_inaccurate")


def _psd(W):
    """Hermitian part, negative eigenvalues (solver round-off) clipped to zero."""
    W = 0.5 * (W + W.conj().T)
    lam, vec = np.linalg.eigh(W)
    return (vec * np.maximum(lam, 0.0)) @ vec.conj().T


def _linearisation(H, W_list):
    """s_k and the constant c_k of the Taylor bound (49) at the point W_list."""
    K = len(H)
    T = np.array([[np.real(np.vdot(H[k], W_list[i])) for i in range(K)] for k in range(K)])  # T[k,i]
    interf = T.sum(axis=1) - np.diag(T)
    s = LOG2E / (interf + 1.0)
    c = np.log2(interf + 1.0) - s * interf
    return s, c


def _coverage_constraints(lag_map, cov, W, B, trW):
    """
    (45h)/(54d):  a^H(o) W a(o) + B tr(W) >= a^H(centre) W a(centre),  for all o in O.
    a^H W a = E @ (lag sums of W)  (exact identity, see models/antenna.py). The lag sums
    get their own auxiliary variable so the solver sees a small dense block (|O| x 121)
    instead of |O| x M^2.
    """
    E, e0 = cov[0], cov[1]
    lagsum = cp.Variable(lag_map.shape[0], complex=True)
    return [lagsum == lag_map @ cp.vec(W, order="C"),
            cp.real(E @ lagsum) + B * trW >= cp.real(e0 @ lagsum)]


def sca_irm(job):
    """
    job: dict with
        H          list of K (M x M) arrays  h_k h_k^H / sigma_C^2  (predicted, eq. 43)
        coverage   list of K tuples (E_k, e0_k): lag phasors of O_{u,k} and of its centre
        lag_op     scipy.sparse lag operator of the UPA
        P_max, gamma, B_values (absolute), W_init (optional list), cfg (dict of solver settings)
    returns dict with w (K x M beamforming vectors) and diagnostics.
    """
    cfg = job["cfg"]
    H = job["H"]
    K = len(H)
    M = H[0].shape[0]
    P_max = job["P_max"]
    lag_op = job["lag_op"]
    info = {"sca_iters": 0, "irm_iters": [], "B": None, "qos_dropped": False, "irm_skipped": []}

    # ---------------- initial point W^(0) (Alg. 1, line 1)
    if job.get("W_init") is not None:
        W_l = [_psd(np.array(Wi)) for Wi in job["W_init"]]
    else:
        W_l = [P_max / K * np.outer(a, a.conj()) / M for a in job["steer"]]

    # ---------------- build the SCA problem (51) once; s, c, B, Gamma are parameters
    W = [cp.Variable((M, M), hermitian=True) for _ in range(K)]
    s_par = cp.Parameter(K, nonneg=True)
    c_par = cp.Parameter(K)
    B_par = cp.Parameter(nonneg=True)
    G_par = cp.Parameter(nonneg=True)
    T = [[_tr(H[k], W[i]) for i in range(K)] for k in range(K)]
    trW = [cp.real(cp.trace(Wk)) for Wk in W]
    R_tilde = []
    for k in range(K):
        total = sum(T[k][i] for i in range(K)) + 1.0
        interf = sum(T[k][i] for i in range(K) if i != k)
        R_tilde.append(cp.log(total) / np.log(2) - s_par[k] * interf - c_par[k])    # eq. (49)
    cons = [sum(trW) <= P_max]                                                      # (45a)
    cons += [Wk >> 0 for Wk in W]                                                   # (45b)
    cons += [R_tilde[k] >= G_par for k in range(K)]                                 # (45d)
    for k in range(K):
        cons += _coverage_constraints(lag_op, job["coverage"][k], W[k], B_par, trW[k])  # (45h)
    prob = cp.Problem(cp.Maximize(sum(R_tilde)), cons)                              # (51)

    def set_point(Wpt):
        s, c = _linearisation(H, Wpt)
        s_par.value, c_par.value = s, c

    t0 = time.time()
    # ---------------- SCA loop (Alg. 1, lines 2-5)
    gammas = [job["gamma"], 0.0] if job["gamma"] > 0 else [0.0]
    W_star = None
    for l in range(1, cfg["sca_lmax"] + 1):
        set_point(W_l)
        if l == 1:
            # "B_k is set as small as possible under the premise of being solvable"
            status = None
            for g in gammas:
                G_par.value = g
                for B in job["B_values"]:
                    B_par.value = B
                    status = _solve(prob, cfg)
                    if _ok(status):
                        break
                if _ok(status):
                    break
            if not _ok(status):
                break
            info["B"] = float(B_par.value)
            info["qos_dropped"] = G_par.value == 0.0 and job["gamma"] > 0
        else:
            status = _solve(prob, cfg)
            if not _ok(status):
                break
        W_new = [_psd(Wk.value) for Wk in W]
        diff = np.sqrt(sum(np.linalg.norm(a - b) ** 2 for a, b in zip(W_new, W_l)))
        scale = np.sqrt(sum(np.linalg.norm(b) ** 2 for b in W_l)) + 1e-12
        W_l = W_new
        W_star = W_new
        info["sca_iters"] = l
        if diff / scale < cfg["sca_eps1"]:
            break

    if W_star is None:   # problem infeasible even with B = Mt and no QoS: keep initial beams
        info["failed"] = True
        W_star = W_l

    info["t_sca"] = time.time() - t0
    t0 = time.time()
    # ---------------- IRM, per user (Alg. 1, lines 6-11)
    s_star, c_star = _linearisation(H, W_star)
    gamma_used = 0.0 if info["qos_dropped"] else job["gamma"]
    B_used = info["B"] if info["B"] is not None else 0.0
    W_final = []
    for c in range(K):
        Mc_val, iters, skipped = _irm_single_user(c, H, W_star, s_star, c_star, gamma_used, B_used,
                                                  job["coverage"][c], lag_op, cfg)
        W_final.append(Mc_val)
        info["irm_iters"].append(iters)
        info["irm_skipped"].append(skipped)

    info["t_irm"] = time.time() - t0
    # rank-one solution -> beamforming vector: principal eigenvector scaled by sqrt(eigenvalue)
    w = []
    for Mc in W_final:
        lam, vec = np.linalg.eigh(Mc)
        w.append(np.sqrt(max(lam[-1], 0.0)) * vec[:, -1])
    info["rank1_ratio"] = [float(np.linalg.eigvalsh(Mc)[-2] / max(np.trace(Mc).real, 1e-12)) for Mc in W_final]
    return {"w": np.array(w), "W_sca": W_star, "W_irm": W_final, "info": info}


def _coverage_constraints_rotated(U, cov, lag_op, Y, B, trY):
    """
    (54d) written on Y = U^H M_c U. Two exact forms; we use whichever is smaller:
      * direct:  a^H(o) M_c a(o) = b^H Y b with b = U^H a(o)       -> |O| x M^2 dense rows
      * lag:     lag sums of U Y U^H = lag_op (U kron conj U) vec(Y) -> n_lag x M^2 dense rows
    """
    E, e0, A, a0 = cov
    if len(A) + 1 < lag_op.shape[0]:
        Bv = A @ U.conj()                    # rows b_o^T = (U^H a(o))^T
        b0 = U.conj().T @ a0
        Q = (Bv.conj()[:, :, None] * Bv[:, None, :]).reshape(len(A), -1)   # conj(b_i) b_j
        q0 = (b0.conj()[:, None] * b0[None, :]).ravel()
        return [cp.real((Q - q0) @ cp.vec(Y, order="C")) + B * trY >= 0]
    return _coverage_constraints(lag_op @ np.kron(U, U.conj()), cov, Y, B, trY)


def _irm_single_user(c, H, W_star, s, cst, gamma, B, coverage, lag_op, cfg):
    """Solve (54) repeatedly for user c with the other users' matrices fixed at W*."""
    K = len(H)
    M = H[0].shape[0]
    p_c = float(np.real(np.trace(W_star[c])))
    lam, vec = np.linalg.eigh(W_star[c])
    if p_c <= 1e-9 or lam[-2] / p_c < cfg["irm_eps2"]:
        # already rank one: (54) would return M = W* with r < eps2 at q = 1
        return W_star[c], 0, True
    # Line 6: V = eigenvectors of the M-1 smallest eigenvalues. eigh sorts ascending, so the
    # full eigenbasis is U = [V, v_max].
    #
    # Implementation trick (exact): we optimise Y = U^H M_c U instead of M_c itself.
    # U is unitary, so M_c = U Y U^H, M_c >= 0 <=> Y >= 0, tr(M_c) = tr(Y), and
    # V^H M_c V is simply the top-left (M-1)x(M-1) block of Y. The LMI (54e) then
    # becomes sparse, which makes each solve ~6x faster than writing V^H M_c V out.
    U = vec
    Mc_val = W_star[c]
    q_done = 0
    for q in range(1, cfg["irm_qmax"] + 1):
        Y = cp.Variable((M, M), hermitian=True)
        r = cp.Variable(nonneg=True)
        Ht = [U.conj().T @ Hk @ U for Hk in H]          # tr(H_k M_c) = tr(U^H H_k U Y)

        def T(k, i):
            return _tr(Ht[k], Y) if i == c else float(np.real(np.vdot(H[k], W_star[i])))

        R_tilde = []
        for k in range(K):
            total = sum(T(k, i) for i in range(K)) + 1.0
            interf = sum(T(k, i) for i in range(K) if i != k)
            R_tilde.append(cp.log(total) / np.log(2) - s[k] * interf - cst[k])     # eq. (55)
        trY = cp.real(cp.trace(Y))
        cons = [trY == p_c,                                                        # (54a)
                Y >> 0,                                                            # (54b)
                r * np.eye(M - 1) - Y[:M - 1, :M - 1] >> 0]                        # (54e)
        cons += [R_tilde[k] >= gamma for k in range(K)]                            # (54c)
        cons += _coverage_constraints_rotated(U, coverage, lag_op, Y, B, trY)     # (54d)
        weight = cfg["irm_w"] ** q
        prob = cp.Problem(cp.Maximize(sum(R_tilde) - weight * r / p_c), cons)      # (54)
        status = _solve(prob, cfg)
        if not _ok(status):
            break
        Mc_val = _psd(U @ Y.value @ U.conj().T)
        q_done = q
        lam, U = np.linalg.eigh(Mc_val)                                            # line 10
        if r.value / p_c < cfg["irm_eps2"]:                                        # line 11
            break
    return Mc_val, q_done, False

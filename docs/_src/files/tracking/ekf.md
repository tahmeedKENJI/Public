# `isac_uav/tracking/ekf.py`

`UserTracker`: everything one UAV believes about one user, and how sure it is, updated slot by slot.

## At a glance

| | |
|---|---|
| **Paper** | Sec. II-B-3: initialisation (25)–(26), Extended Kalman Filter (27)–(34) |
| **Depends on** | `tracking/evolution.py` (models, Jacobians), `models/geometry.wrap_angle` |
| **Used by** | `simulation/o2d.py`: one tracker per user, in `Simulator.trackers` |
| **Overview page** | [tracking](../../modules/tracking.html) · [API](../../api/isac_uav/tracking/ekf.html) |

## The idea in plain words

A **Kalman filter** keeps two things about each user:

* the **estimate** e: the best guess of the state;
* the **covariance** P: how uncertain that guess is (a 5×5 matrix; large means unsure).

Every slot it does two steps:

1. **Predict.** Move the estimate forward with the evolution model g. The uncertainty grows, because
   the user may have deviated: P ← G P G<sup>T</sup> + Q.
2. **Update.** A new radar measurement m arrives with its own uncertainty R (from the CRLB). Blend the
   prediction and the measurement, trusting whichever is more certain. The **Kalman gain** K decides
   the weighting. The uncertainty shrinks.

"Extended" means g and h are not linear, so they are linearised at the current estimate (the Jacobians
G and H).

The **predicted** angles and their 2×2 covariance are what the beam designer uses. The covariance
becomes the confidence ellipse of Fig. 7, and the ellipse becomes the coverage constraint.

## Life of a tracker

```
measurement #1 --eq. (25)-->  position known, velocity unknown
                               prediction: "the user stays where it is", uncertainty grows by Q
measurement #2 --eq. (26)-->  heading from the two positions; speed from the Doppler  [ASSUMED]
measurement #3+ --EKF------>  predict (29)-(31), update (32)-(34)
```

## `UserTracker(cfg, anchor, net)`

**What it does.** Creates an empty tracker attached to an **anchor** UAV, the UAV whose coordinates the
state is expressed in. The anchor's model (static or mobile) comes from `net.model_for(anchor)`.

**Attributes.** `e` (state), `P` (covariance), `slot` (slot of the last update), `n_meas` (number of
measurements so far), `anchor`, `model`.

## `predict_to(slot, net)`: eqs. (29)–(31)

**What it does.** Returns the predicted (e, P) for a later slot **without changing** the tracker. It is
called by `prediction()` and by `update()`.

**How.** It repeats one step per elapsed slot:

```
if n_meas < 2:                 # velocity unknown: hold position, grow uncertainty
    e = g([theta, phi, d, 0, 0], vel);   P = P + Q
else:
    G = numerical_jacobian(g, e)          # eq. (30)
    e = g(e, vel)                         # eq. (29)
    P = G @ P @ G.T + Q                   # eq. (31)
```

**Watch out.** `vel` is the anchor UAV's velocity during that slot (`net.uav_vel`). It is zero for static
UAVs, and it matters for mobile ones (eq. 37).

## `prediction(slot, net)`

**What it does.** Packages what the beam designer needs for that slot:

| Key | Meaning |
|---|---|
| `theta`, `phi`, `d` | predicted direction and distance (from the model's `angles`) |
| `Sigma_rad` | 2×2 covariance of (θ, φ): the confidence ellipse |
| `pos` | predicted global position (x, y, z), used by load and direction planning |

## `update(slot, m, R, net)`: eqs. (25)–(26), (32)–(34)

**What it does.** Takes a measurement m = (θ, φ, range, radial velocity) with covariance R. One of
three branches runs, depending on `n_meas`:

1. **First measurement (eq. 25).** The state is (θ, φ, d, 0, 0). The position part of P comes from R
   mapped through the coordinate change; the speed gets a broad prior (`init_sigma_v` = 5 m/s), and the
   heading is completely unknown (variance π²).
2. **Second measurement (eq. 26).** The heading is the direction from the first position to the second:
   `phiv = arctan2(dy, dx)`. The paper gives no speed, so we take it from the Doppler: v = v<sub>r</sub> /
   (sinθ cos(φ − φ<sub>v</sub>)). If that projection is too small to be reliable (< 0.3), the speed comes
   from the displacement instead. A negative speed means the user actually moves the other way, so the
   heading is flipped. The result is clipped to `max_user_speed`.
3. **Third and later (eqs. 32–34): the standard EKF update.**

```
e_pred, P_pred = predict_to(slot)
H = numerical_jacobian(h, e_pred)              # measurement Jacobian
S = H P_pred H^T + R                           # innovation covariance
K = P_pred H^T S^-1                            # Kalman gain, eq. (32)
e = e_pred + K (m - h(e_pred))                 # eq. (33), residual with wrapped azimuth
P = (I - K H) P_pred                           # eq. (34), then symmetrised
```

**Watch out.** The heading after measurement #2 can be off by ~10°: two positions only 0.3 m apart,
each with centimetre-level error, give a rough direction. The EKF then corrects it over the following
slots (see `python -m isac_uav track`).

## `handover(new_anchor, net)`

**What it does.** When the load optimisation moves a user to another UAV, the state is re-expressed in
the new UAV's coordinates:

```
state --to_global (old UAV)--> (x, y, z, v, phiv) --from_global (new UAV)--> new state
P_new = J2 J1 P J1^T J2^T       # covariance through both coordinate changes (Jacobians J1, J2)
```

**Why.** The paper doesn't discuss this step, but it is forced by the state definition: a state relative
to UAV 1 is meaningless to UAV 3. Without it, the next prediction would be in the wrong coordinates.

## Try it

```
python -m isac_uav track
```

This runs the Fig. 7 scenario for 5 slots and prints, per slot, the rate, the ellipse used and the
tracker's speed and heading. To look inside:

```
from isac_uav.config import SimConfig
from isac_uav.simulation.experiments import fig7_scenario
from isac_uav.simulation.o2d import Simulator, Scheme
cfg, users = fig7_scenario(SimConfig())
sim = Simulator(cfg, Scheme(direction_planning=False), users, seed=1)
for _ in range(4): _ = sim.step()       # 4 slots (the first beams are solved in slot 2)
tr = sim.trackers[0]
tr.n_meas, tr.e, tr.P.diagonal()
```

## Tests and related pages

* The tracker is exercised end to end by the Fig. 7 experiment; its building blocks by the
  `evolution` tests.
* Next: [beam_coverage.py](beam_coverage.html) turns `Sigma_rad` into the set of directions to cover.

# `isac_uav/tracking/evolution.py`

The two state-space models the tracker runs on: how a user's state changes from one slot to the next,
and what a radar measurement of that state should look like.

## At a glance

| | |
|---|---|
| **Paper** | Sec. II-B (static UAVs): eqs. (11), (13)–(14), (27), (36). Sec. II-C (mobile UAVs): eqs. (37)–(42) |
| **Depends on** | NumPy, `models/geometry.wrap_angle` |
| **Used by** | `tracking/ekf.py`, `simulation/network.py` (which hands each UAV its model), tests |
| **Overview page** | [tracking](../../modules/tracking.html) · [API](../../api/isac_uav/tracking/evolution.html) |

## The idea in plain words

A Kalman filter needs two models:

* **Evolution model g(·)**: "if the user is *here* moving *like this* now, where will it be one slot
  (10 ms) later?" Real users don't move perfectly straight, so the model also has random **evolution
  noise** with covariance Q.
* **Measurement model h(·)**: "if the user is in this state, what would the radar measure?"

The **state** e is a short vector of numbers describing the user. Its form depends on the UAV:

| UAV | State e (5 numbers) | Why |
|---|---|---|
| static | (θ, φ, d, v, φ<sub>v</sub>): angles and distance seen from the UAV, plus speed and heading | the paper's choice in Sec. II-B: the measurement is almost the state |
| mobile | (x<sup>U</sup>, y<sup>U</sup>, z<sup>U</sup>, v, φ<sub>v</sub>): user position *relative to the UAV*, plus speed and heading | the UAV moves, so positions are easier to propagate (Sec. II-C) |

Both models expose the same methods, so the filter never needs to know which one it runs.

## `numerical_jacobian(f, x, eps=None)`

**What it does.** The matrix of partial derivatives ∂f/∂x, computed by central differences:
(f(x + δ) − f(x − δ)) / 2δ for each component of x.

**Why.** The EKF needs the Jacobians G = ∂g/∂e and H = ∂h/∂e (eq. 30). The paper only says they "should
be calculated". Numerical ones avoid hand-derivation mistakes, and with 5 states they cost nothing.

**Watch out.** The default step is 1e-6 × max(1, |x<sub>i</sub>|): small enough to be accurate, large
enough to avoid round-off.

## `StaticUAVModel`

### `g(e, uav_vel=None)`: eq. (11)

**What it does.** Advances (θ, φ, d) by one slot for a user moving at speed v with heading
φ<sub>v</sub>. Speed and heading stay the same (they change only through the noise).

```
dlt = phi - phiv
theta' = theta + v*T*cos(dlt)*cos(theta)/d
phi'   = phi   - v*T*sin(dlt)/sin(theta)/d
d'     = d     + v*T*cos(dlt)*sin(theta)
```

**Intuition.** The user moves v·T (at most 0.3 m) along its heading. The part of that step along the
line of sight changes d; the part across it changes the angles, and more so when the user is close
(divide by d).

**Watch out.** This is a first-order (Euler) step. Over 50 slots it drifts by millimetres from exact
straight-line motion, which the evolution noise absorbs (see the test).

### `h(e)`: eqs. (13)–(14)

(θ, φ, d, v sinθ cos(φ − φ<sub>v</sub>)): the state's own angles and distance, plus the radial velocity
the Doppler would see.

### `Q`, `angles`, `angle_cov`, `from_measurement`, `to_global`, `from_global`

| Member | Does |
|---|---|
| `Q` | diag(std²) from `cfg.evolution_std_static()`, eq. (27) |
| `angles(e)` | (θ, φ, d) of the state: just its first three entries |
| `angle_cov(e, P)` | Σ<sup>rad</sup>, the 2×2 covariance of (θ, φ) = top-left block of P (eq. 36) |
| `from_measurement(m, uav_pos)` | state from one measurement: (θ, φ, d, 0, 0) (velocity unknown yet) |
| `to_global(e, uav_pos)`, `from_global(G, uav_pos)` | to and from a UAV-independent description (x, y, z, v, φ<sub>v</sub>), used when a user is handed to another UAV |

## `MobileUAVModel`

### `g(e, uav_vel=(v_U, phi_U))`: eq. (37)

**What it does.** The user's relative position changes by its own motion **minus** the UAV's motion:

```
x' = x + v*T*cos(phiv) - vU*T*cos(phiU)
y' = y + v*T*sin(phiv) - vU*T*sin(phiU)
z' = z                                  # both stay at their heights
```

**Watch out.** `uav_vel` must be the UAV's velocity *during that slot*. The tracker asks
`Network.uav_vel` for it, which is why the network keeps a history.

### `h(e)`: eq. (38)

Angles and distance from (x, y, z), plus the radial velocity:

```
theta = arctan2(hypot(x, y), z)   # quadrant-correct: gives 90..180 deg for z < 0
phi   = arctan2(y, x)
dU    = norm(x, y, z)
vr    = v * (x/dU*cos(phiv) + y/dU*sin(phiv))
```

### `angle_cov(e, P)`: eqs. (40)–(42)

The state holds positions, but the beam needs an angle uncertainty. So the position covariance is
carried over through the Jacobian J = ∂(θ, φ)/∂(x, y, z): Σ<sup>Ψ</sup> = J P<sub>xyz</sub> J<sup>T</sup>.

## `measurement_residual(m, m_pred)`

m − h(e), with the azimuth difference wrapped to (−π, π]. Without wrapping, a measurement of 179° against
a prediction of −179° would look like a 358° error and throw the filter off.

## Try it

```
from isac_uav.config import SimConfig
from isac_uav.tracking.evolution import StaticUAVModel
import numpy as np
m = StaticUAVModel(SimConfig())
e = np.array([np.deg2rad(138), np.deg2rad(60), 134.5, 30.0, np.pi/4])
m.g(e) - e            # one slot: tiny changes in theta, phi and d (~0.3 m of motion in total)
m.h(e)                # what the radar would measure
```

## Tests and related pages

* `test_static_evolution_model_matches_straight_line_motion`: 50 steps of (11) against exact geometry.
* `test_mobile_model_measurement_matches_static_model`: both h(·) agree for the same user.
* Next: [ekf.py](ekf.html), which runs these models.

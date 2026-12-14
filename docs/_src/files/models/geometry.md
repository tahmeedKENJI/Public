# `isac_uav/models/geometry.py`

Converting between positions (x, y, z) and the angles and distance (θ, φ, d) a UAV sees.

## At a glance

| | |
|---|---|
| **Paper** | Fig. 2 (coordinate system), eq. (25) |
| **Depends on** | NumPy only |
| **Used by** | `channel` callers, `tracking/evolution.py`, `tracking/ekf.py`, `optimization/coalition.py`, `simulation/o2d.py`, tests |
| **Overview page** | [models](../../modules/models.html) · [API](../../api/isac_uav/models/geometry.html) |

## The idea in plain words

A UAV's antenna array "sees" a user as a **direction** plus a **distance**:

* **d**: the straight-line distance from the UAV to the user, in metres.
* **θ (theta), elevation**: the angle between the straight-up direction (+z) and the line to the user.
  Straight up is 0°, horizontal is 90°, straight down is 180°. The UAVs fly at 100 m and look down
  at ground users, so **every user has θ between 90° and 180°**. For example, the user of Figs. 7
  and 9 is at θ = 138°.
* **φ (phi), azimuth**: the compass direction in the horizontal plane, measured from the +x axis toward +y.

Most confusion in array-processing code comes from mixing conventions (elevation from the horizon
vs from the vertical). This file is the one place where the convention is fixed.

## `relative_spherical(uav_pos, user_pos)`

**What it does.** Gives the (θ, φ, d) of a user as seen from a UAV.

**In.** `uav_pos` = (x, y, h); `user_pos` = (x, y, 0), or an array of users with shape (K, 3).
**Out.** `theta, phi, d`: scalars, or arrays of shape (K,).

**How.**

```
rel   = user_pos - uav_pos                   # vector from UAV to user
d     = norm(rel)
theta = arccos(rel_z / d)                    # angle from +z
phi   = arctan2(rel_y, rel_x)                # quadrant-correct azimuth in (-pi, pi]
```

**Watch out.** `arctan2(y, x)` is used rather than `arctan(y/x)`, because the latter loses the
quadrant: a user at (−1, −1) and one at (1, 1) would get the same angle. The argument of `arccos` is
clipped to [−1, 1] so round-off can't produce NaN.

## `spherical_to_cartesian(uav_pos, theta, phi, d)`

**What it does.** The inverse: turns (θ, φ, d) back into a position. This is eq. (25), plus the UAV's
own position. The tracker uses it when it has only one measurement of a user.

```
x = x_uav + d sin(theta) cos(phi)
y = y_uav + d sin(theta) sin(phi)
z = z_uav + d cos(theta)            # cos(theta) < 0 for ground users: z goes down from the UAV
```

## `horizontal_distance(a, b)`

**What it does.** Distance in the ground plane only, ignoring height. The paper's 100 m service radius is
horizontal, so this decides whether a UAV can serve a user.

## `wrap_angle(x)`

**What it does.** Maps any angle into (−π, π]. Needed whenever two azimuths are subtracted: the
difference between 179° and −179° is 2°, not 358°. The EKF applies it to φ and to the heading φ<sub>v</sub>.

## Try it

```
from isac_uav.models.geometry import relative_spherical
import numpy as np
th, ph, d = relative_spherical([0, 0, 100], [45, 45*np.sqrt(3), 0])
np.rad2deg(th), np.rad2deg(ph), d          # (138.0, 60.0, 134.5): the Fig. 7 / Fig. 9 user
```

## Tests and related pages

* `test_crlb_calibration_reproduces_fig7_slot1` checks that this user sits at θ = 138°.
* `test_mobile_model_measurement_matches_static_model` uses the round trip through these conversions.
* Next: [antenna.py](antenna.html), which turns (θ, φ) into the array's response.

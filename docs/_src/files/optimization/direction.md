# `isac_uav/optimization/direction.py`

Where the two mobile UAVs fly: toward the users who need them.

## At a glance

| | |
|---|---|
| **Paper** | Sec. IV-C (direction planning of mobile UAVs) |
| **Depends on** | NumPy, `scipy.optimize.minimize` |
| **Used by** | `simulation/o2d.py` (end of every slot, direction-planning schemes), the CLI `plan` command, tests |
| **Overview page** | [optimization](../../modules/optimization.html) · [API](../../api/isac_uav/optimization/direction.html) |

## The idea in plain words

The paper's rule: a mobile UAV first goes after users who are **left out** because their nearest UAV
is full. If everyone is connected, it moves to the best spot for **its own** users.

"Best spot for a group of points" means the point with the smallest **total distance** to all of them:
the **Fermat point** (also called the geometric median). For three points forming a right triangle it is
inside the triangle, not at its centroid. There is no closed formula for many points, so it is found
numerically.

## `fermat_point(points)`

**What it does.** Minimises Σ‖x − p<sub>i</sub>‖ over x in the ground plane, starting from the centroid,
with Nelder–Mead: the same simplex method as MATLAB's `fminsearch`, which the paper uses.

**Watch out.** Only x and y are used (the UAV keeps its height). With a single point, the point itself
is returned.

## `plan_targets(mobile_ids, uav_pos, assign, user_pos_est, detected)`

**What it does.** Returns `{u: target (x, y) or None}` for each mobile UAV.

```
unconnected = detected users with assign == -1
each unconnected user -> the nearest mobile UAV
for each mobile UAV:
    has unconnected users -> Fermat point of those users
    else, has own users   -> Fermat point of its own users
    else                  -> None (hover)
```

**Watch out.** It uses *estimated* positions (from the trackers), never the true ones.

## `step_toward(pos, target, speed, T)`

**What it does.** Moves at most speed × T toward the target and returns the new position and the
velocity (v<sup>U</sup>, φ<sup>U</sup>) during the slot. The mobile-UAV tracking model (37) needs that velocity.

**Watch out.** At the Table III values (30 m/s, 10 ms) one step is 0.3 m: 30 m over the whole 100-slot
run of Fig. 6. This small range is why direction planning shows little benefit here
(see [results](../../guide/results.html#fig-6-with-vs-without-direction-planning)).

## Try it

```
python -m isac_uav plan
```

```
from isac_uav.optimization.direction import fermat_point
import numpy as np
fermat_point(np.array([[0, 0], [1, 0], [0, 1.0]]))    # [0.211, 0.211], not the centroid [0.333, 0.333]
```

## Tests and related pages

* `test_fermat_point_of_right_triangle`
* Next: [simulation/network.py](../simulation/network.html) records where the UAVs went.

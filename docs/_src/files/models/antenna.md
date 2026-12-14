# `isac_uav/models/antenna.py`

The uniform planar array (UPA): how 36 antennas respond to a direction, and the beam gain they form.

## At a glance

| | |
|---|---|
| **Paper** | Sec. II-A, eq. (6); used by (4), (9), (15), (17), (43), (45h) |
| **Depends on** | NumPy, `scipy.sparse` |
| **Used by** | `simulation/o2d.py`, `optimization/coalition.py` (through a `UPA` object), `plotting/figures.py`, the CLI, tests |
| **Overview page** | [models](../../modules/models.html) · [API](../../api/isac_uav/models/antenna.html) |

## The idea in plain words

Each UAV carries a 6×6 grid of antennas, half a wavelength apart (λ/2 = 5 mm at 30 GHz). A wave
arriving from direction (θ, φ) reaches each antenna at a slightly different time, i.e. with a
different **phase**. The list of those 36 phase factors is the **steering vector** a(θ, φ).

* **Receiving:** adding up the 36 antenna signals with the right phases makes signals from one
  direction add up (gain), while others partly cancel.
* **Transmitting:** a **beamforming vector** w (36 complex weights) does the same in reverse. The
  power that reaches direction (θ, φ) is the **beam gain** |a<sup>H</sup>(θ, φ) w|².
* Pointing w = a(θ₀, φ₀)/√36 at a user gives the maximum gain, 36 (= M<sub>t</sub>, about 15.6 dB).
  Pointing slightly off loses a little; pointing far off loses a lot.

## `UPA(Mx, My, spacing_over_lambda=0.5)`

**What it does.** Stores the array size and the index (m<sub>x</sub>, m<sub>y</sub>) of each of the
M = M<sub>x</sub>M<sub>y</sub> antennas, then pre-computes the "lag operator" (see below).

**How.** Antenna number `n = mx*My + my`. This ordering is exactly what `np.kron(a_x, a_y)` produces, so
the code's steering vector equals the paper's Kronecker form (6).

```
self.kd = 2*pi*spacing_over_lambda      # = pi for half-wavelength spacing
self.mx = repeat(arange(Mx), My)        # 0,0,0,0,0,0,1,1,...
self.my = tile(arange(My), Mx)          # 0,1,2,3,4,5,0,1,...
```

## `UPA.steering(theta, phi)`: eq. (6)

**What it does.** Returns a(θ, φ).

**In.** Angles in radians; scalars or arrays of any shape.
**Out.** Complex array of shape `(..., M)`: one row per direction.

**How.**

```
u = sin(theta) cos(phi)             # spatial frequency along x (divided by pi)
v = sin(theta) sin(phi)             # spatial frequency along y
a = exp(-1j * kd * (mx*u + my*v))   # one phase per antenna
```

**Watch out.** Every entry has magnitude 1, so ‖a‖² = M. The sign convention (−j) does not matter as
long as it is the same everywhere, and here it is.

## `UPA.gain(w, theta, phi)`

**What it does.** |a<sup>H</sup>(θ, φ) w|²: how much power the beam w sends toward (θ, φ).
`w` may also be a matrix whose columns are several beams.

**Watch out.** The gain scales with ‖w‖². Divide by ‖w‖² · M for a normalised gain between 0 and 1,
as `plotting.figures.beampattern` does.

## Lag sums: `_build_lags`, `lag_op`, `lag_phasors`

This is a speed-up, not part of the paper. You can skip it on a first read.

**The problem.** The beam-coverage constraint (45h) asks for a<sup>H</sup>(o) W a(o) at hundreds of
directions o, where W is a 36×36 matrix. Written naively, each one touches all 1296 entries of W.

**The trick.** a<sup>H</sup>Wa = Σ<sub>i,j</sub> a<sub>i</sub><sup>*</sup> W<sub>ij</sub> a<sub>j</sub>, and
a<sub>i</sub><sup>*</sup>a<sub>j</sub> depends only on the *difference* of the antenna indices (the "lag"):
(Δm<sub>x</sub>, Δm<sub>y</sub>) with each component in −5…5, so 11 × 11 = 121 lags. So:

1. `lag_op` (sparse, 121 × 1296) adds up W along each lag: `lagsum = lag_op @ vec(W)`;
2. `lag_phasors(theta, phi)` gives, for each direction, the 121 phase factors e<sup>−jkd(Δm<sub>x</sub>u + Δm<sub>y</sub>v)</sup>;
3. a<sup>H</sup>Wa = `lag_phasors(...) @ lagsum`, a 121-term dot product per direction.

The result is exact, not an approximation (see the test below). It makes the convex solver about 10×
lighter.

## Try it

```
from isac_uav.models.antenna import UPA
import numpy as np
upa = UPA(6, 6)
a = upa.steering(np.deg2rad(138), np.deg2rad(60))
w = a / np.sqrt(36)                                   # unit-power beam toward the user
upa.gain(w, np.deg2rad(138), np.deg2rad(60))          # 36.0  (full array gain)
upa.gain(w, np.deg2rad(148), np.deg2rad(60))          # about 20: 10 degrees off
```

From the shell, this prints the gain against pointing error:

```
python -m isac_uav steering
```

## Tests and related pages

* `test_steering_is_kronecker_product_eq6`: (6) as a Kronecker product equals `steering`.
* `test_lag_identity_for_coverage_constraint`: the lag trick equals a<sup>H</sup>Wa exactly.
* Next: [channel.py](channel.html) multiplies the steering vector by path loss and phase.

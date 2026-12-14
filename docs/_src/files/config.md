# `isac_uav/config.py`

Every number the simulation uses, in one place, each tagged with where it comes from.

## At a glance

| | |
|---|---|
| **Paper** | Table III, the first paragraphs of Sec. V, and a few values from Secs. II–III |
| **Depends on** | nothing (only NumPy and the standard library) |
| **Used by** | every other module: functions receive a `cfg` object, and `models/sensing.py` imports the constant `C_LIGHT` |
| **Overview page** | [config](../modules/config.html) · [API](../api/isac_uav/config.html) |

## The idea in plain words

A simulation paper is full of numbers: power, frequency, slot length, antenna count, noise levels and
so on. Scattering them through the code makes it impossible to answer "which values come from the
paper, and which did we invent?". So they all live in one object, and each one carries a tag:

* `[Table III]`, `[Sec. V]`, `[Sec. X]`: taken from the paper;
* `[ASSUMED]`: the paper does not give it, so we chose a value (the comment above it says why);
* `[IMPLEMENTATION]`: a numerical setting such as the solver tolerance.

`python -m isac_uav params` prints every value with its tag.

## Unit helpers: `db2lin`, `dbm2watt`, `C_LIGHT`

**What it does.** Converts decibels to linear values. The paper gives powers in dBm and gains in dB;
the formulas need watts and plain ratios.

```
db2lin(x_db)   = 10 ** (x_db / 10)          # -61.9 dB  -> 6.46e-7
dbm2watt(x)    = 10 ** ((x - 30) / 10)      # 30 dBm    -> 1 W,   -83 dBm -> 5.0e-12 W
C_LIGHT = 3e8                               # speed of light, m/s
```

**Watch out.** dBm is relative to 1 milliwatt, so subtract 30 before converting to watts.

## `SimConfig`: the parameter set

**What it does.** A frozen dataclass: a plain container of named values that cannot be changed after
it is created. "Frozen" protects you from one function quietly changing a value that another one relies on.

The fields come in three blocks:

| Block | Examples | Source |
|---|---|---|
| Table III | `P_tmax_dbm = 30`, `fc_ghz = 30`, `slot_T = 0.01`, `alpha_db = beta_db = -61.9`, `noise_dbm = -83`, `mobile_uav_speed = 30` | Table III |
| Section V | `radius = 100`, `h = 100`, UAV positions, `Mx = My = 6`, evolution-noise stds `sigma_*`, `frame_len = 10`, `K_max = 4`, `n_users = 16` | Sec. V |
| Assumed / implementation | `n_sam = 256`, `fs = 500e6`, `qos_gamma = 1`, `B_ladder`, SCA/IRM thresholds, solver | ours, explained in comments |

**Watch out.**

* `n_sam` (N<sub>sam</sub> in eq. 19) is the only value tuned to match a figure. It sets how accurate
  every radar measurement is, and it was chosen so the first ellipse of Fig. 7(a) is ≈ 0.1 rad.
* `B_ladder` holds multiples of M<sub>t</sub>. The code multiplies by `upa.M` before use.

## Derived properties: `M`, `wavelength`, `P_tmax`, `alpha`, `beta`, `noise`

**What it does.** Quantities computed from the fields, always in SI units. Use these in formulas, never
the `_db` / `_dbm` fields directly.

| Property | Value (defaults) |
|---|---|
| `cfg.M` | 36 antennas (6×6) |
| `cfg.wavelength` | c / f<sub>c</sub> = 0.01 m |
| `cfg.P_tmax` | 1.0 W |
| `cfg.alpha`, `cfg.beta` | 6.46e-7 (channel and radar gain at 1 m) |
| `cfg.noise` | 5.0e-12 W |

## `evolution_std_static()`, `evolution_std_mobile()`

**What it does.** Returns the five standard deviations of the "evolution noise", i.e. how much a user's
state can randomly change in one slot. The EKF squares them to build its matrix Q (eq. 27).

* Static UAV state: (θ, φ, d, v, φ<sub>v</sub>), so the stds are (0.02°, 0.02°, 0.02 m, 0.025 m/s, 0.02°).
* Mobile UAV state: (x, y, z, v, φ<sub>v</sub>), so the stds are (0.025 m, 0.025 m, 0.01 m, 0.025 m/s, 0.02°).

Degrees are converted to radians here.

## `with_(**changes)` and `key()`

**What it does.** `with_` returns a copy with some fields changed: this is how one experiment runs
with an 8×8 array or K<sub>max</sub> = 2 without touching anything else. `key()` returns a short hash of
all values, which can be used to name results.

```
cfg8 = cfg.with_(Mx=8, My=8)
```

## Try it

```
from isac_uav.config import SimConfig
cfg = SimConfig()
cfg.P_tmax, cfg.noise, cfg.wavelength, cfg.M      # (1.0, 5.01e-12, 0.01, 36)
cfg.with_(K_max=2).K_max                          # 2
```

Or from the shell: `python -m isac_uav params`.

## Tests and related pages

* Every test builds a `SimConfig()`.
* [Assumptions & deviations](../guide/assumptions.html) explains each `[ASSUMED]` value and how
  sensitive the results are to it.

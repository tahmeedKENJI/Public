# `isac_uav/simulation/o2d.py`

The heart of the replication: the omnidirectional-to-directional (O2D) protocol, one time slot at a time.
Every other module is called from here.

## At a glance

| | |
|---|---|
| **Paper** | Sec. II-A (frame structure, Fig. 1), with the whole of Secs. II–IV applied in order |
| **Depends on** | everything in `models/`, `tracking/`, `optimization/`, plus `simulation/network.py` |
| **Used by** | `simulation/experiments.py` (every figure), the CLI (`track`, `slot`), the notebook |
| **Overview page** | [simulation](../../modules/simulation.html) · [execution flow](../../guide/execution-flow.html) · [API](../../api/isac_uav/simulation/o2d.html) |

## The idea in plain words

Time is cut into **slots** of 10 ms, grouped into **frames** of 10 slots.

* **Slot 1 of each frame (omni):** the UAVs broadcast without beams. Users get a low rate, but every
  user within range sends back an echo, which is how new users are **found**.
* **Slots 2–10 (directional):** each UAV aims beams where it *predicts* its users are, using the trackers.
  The rate is high, and the echoes of these beams keep the trackers sharp.

The simulator plays this out, for a given **scheme** (which parts of the paper's method are switched on).

## `Scheme`

A small frozen dataclass:

| Field | True | False |
|---|---|---|
| `dynamic_load` | coalition game in directional slots | "fixed load": the nearest-UAV rule every slot |
| `direction_planning` | mobile UAVs fly to Fermat points | mobile UAVs hover |
| `feedback_based` | the benchmark of [27]: sensing SNR × 0.1, rate × 0.9 | the proposed ISAC scheme |

Ready-made: `PROPOSED`, `FIXED_LOAD`, `FEEDBACK` (and five more in `experiments.py`).

## `make_users(cfg, rng, n_users=None, static=False)`

Places users uniformly in the 240 m × 240 m square at ground level, each with a speed uniform in 5–30 m/s
(0 if `static`) and a uniform random heading. Returns a dict `{"pos": (K, 3), "speed": (K,), "heading": (K,)}`.
The same `rng` seed gives the same users, which is how different schemes are compared on the same drop.

## `solver_settings(cfg)`

Copies the solver-related config values into a plain dict for the `sca_irm` job. A plain dict travels
cheaply to worker processes.

## `Simulator(cfg, scheme, users, seed=0, executor=None, record_beams=False, prior_users=None)`

| Argument | Meaning |
|---|---|
| `executor` | a process pool: if given, the UAVs' beam problems are solved in parallel |
| `record_beams` | also store the beams and predictions in the log (Figs. 7, 9) |
| `prior_users` | which users have vague prior information in slot 1 (default: a random half) |

**State.** `trackers` (one `UserTracker` or None per user), `assign` (the load), `prev_beams` (for warm
starts), the users' true `user_pos` / `user_speed` / `user_heading`, `net`, `log`.

## `step()`: one slot, in six blocks

Read this method with the paper's Fig. 1 open. The comments in the code mark the same blocks.

### 0. Slot 1 only: `_initial_vague_info`

Half the users (`prior_info_fraction`, `[ASSUMED]`) get one omni measurement from their nearest static
UAV before the first slot ("vague sensing data" in Sec. II-A).

### 1. Predict

Every detected user's tracker predicts its direction, distance, position and 2×2 angular covariance for
this slot (`tracker.prediction`).

### 2. Load

* Omni slot, or a fixed-load scheme: `initial_preference` on the *predicted* positions.
* Directional slot with dynamic load: start from the current load, unassign users who are no longer
  detected or whose UAV is inactive, then run `coalition_game`.
* Then **handover**: each loaded user's tracker is moved to its serving UAV's coordinates, and its
  prediction is recomputed.

### 3. Transmit

* **Omni:** rate from eq. (8) for each loaded user (true distance).
* **Directional:** for each UAV with users, `_beam_job` builds a job from the **predictions**: channel
  (43) and coverage set from the ellipse. `sca_irm` then runs for all UAVs (in parallel if there is an
  executor). The rate is then computed with the **true** channels (eqs. 4, 9, 10).
* The feedback-based scheme multiplies the rates by 0.9.

### 4. Sense: `_sense(k, u, slot, beams, omni)`

Every loaded user is sensed by its UAV. Every other user is sensed by its nearest active UAV, in omni
slots, or in directional slots if already detected (through the side lobes of that UAV's beams). For each:

```
echo SNR0 (omni, or eq. 15 with that UAV's beams)  [x 0.1 for the feedback benchmark]
SNR1 with the receive beam steered at the prediction (eq. 17)
R = measurement_covariance(...)                    (eqs. 19-24)
m = true measurement + noise ~ N(0, R)             (eqs. 13-14)
tracker.update(m, R)                               (eqs. 25-34)
```

A user too weak to be heard (SNR0 < 1e-9) is skipped.

### 5. Record

A dict appended to `self.log` (and returned):

| Key | Content |
|---|---|
| `slot`, `omni` | slot number; whether it was an omni slot |
| `total_rate`, `uav_rate` (U,), `user_rate` (K,) | rates in bps/Hz |
| `assign` (K,) | the load used in this slot |
| `uav_pos`, `user_pos`, `est_pos` | true UAV and user positions; estimated user positions (NaN if undetected) |
| `Sigma_rad` | {user: 2×2 covariance used for its beam} |
| `B`, `qos_dropped` | per UAV: the B<sub>k</sub> used, and whether QoS was dropped |
| `beams`, `preds` | only with `record_beams=True` |

### 6. Move

Mobile UAVs (direction-planning schemes) take one `step_toward` their `plan_targets` target, computed
from the trackers' next-slot predictions. Then `_move_users` moves each user in a straight line, and
adds a little random change to speed and heading (the evolution noise).

## `run(n_slots, progress=None)`

Calls `step()` n times and returns the log. `progress(entry)` is called after each slot (the experiments
use it to print a live status line).

## Watch out

* **Predicted versus true.** The optimisers only ever see predictions (`preds`); the rates are scored with
  `_true_relative`. Confusing the two would make sensing look irrelevant.
* **Warm starts.** A UAV reuses its previous beam matrices only if it serves exactly the same users.
* **Run time.** A directional slot of the full network takes 0.5–2 minutes on 4 cores: almost all of it
  is spent in `sca_irm`.

## Try it

```
python -m isac_uav slot --slots 2 --users 4          # about a minute
```

```
from isac_uav.config import SimConfig
from isac_uav.simulation.o2d import Simulator, PROPOSED, make_users
import numpy as np
cfg = SimConfig()
sim = Simulator(cfg, PROPOSED, make_users(cfg, np.random.default_rng(0), 4), record_beams=True)
e1 = sim.step()            # omni slot (instant)
e2 = sim.step()            # first directional slot (solves the beams)
e2["assign"], e2["user_rate"], e2["B"]
```

## Related pages

[Execution flow](../../guide/execution-flow.html) draws this method as a diagram;
[assumptions](../../guide/assumptions.html#3-interpretations-of-the-protocol) lists the protocol
details we had to interpret.

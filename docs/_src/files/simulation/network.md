# `isac_uav/simulation/network.py`

`Network`: where the six UAVs are, where they were, and how they moved.

## At a glance

| | |
|---|---|
| **Paper** | Sec. II-A (network layout), Sec. V (positions), "mobile UAVs join in the second slot" |
| **Depends on** | `tracking/evolution.py` (one model object per UAV type) |
| **Used by** | `simulation/o2d.py` (the simulator owns one); trackers query it |
| **Overview page** | [simulation](../../modules/simulation.html) · [API](../../api/isac_uav/simulation/network.html) |

## The idea in plain words

The trackers express users relative to a UAV, so they must know where that UAV was in any past slot and
how fast it was moving. This small class is the shared memory for that. UAVs 1–4 are static at
(±50, ±50); UAVs 5–6 are mobile and start at (±150, 0). All fly at 100 m.

## `Network(cfg, mobile_join_slot=2)`

| Attribute | Meaning |
|---|---|
| `U` | number of UAVs (6) |
| `is_mobile`, `mobile_ids` | which UAVs move (indices 4 and 5, shown to the user as UAVs 5 and 6) |
| `pos` | current positions, shape (U, 3) |
| `_pos_hist`, `_vel_hist` | position at each slot; velocity (v<sup>U</sup>, φ<sup>U</sup>) during each slot |

## Methods used by trackers

| Method | Returns |
|---|---|
| `uav_pos(u, slot)` | position of UAV u at that slot; if the slot was not recorded, the nearest recorded one |
| `uav_vel(u, slot)` | (speed, heading) during that slot; (0, 0) if unknown or static |
| `model_for(u)` | the `StaticUAVModel` or `MobileUAVModel` to use for users anchored at u |

## Bookkeeping used by the simulator

| Method | Does |
|---|---|
| `active(slot)` | boolean array: static UAVs always; mobile UAVs from slot 2 on |
| `snapshot(slot)` | records the current positions for that slot (called at the start of each step) |
| `set_motion(slot, new_pos, vels)` | records velocities during the slot, then moves the UAVs |

**Watch out.** Indices are 0-based in code (UAV index 4) and 1-based in the paper and figures (UAV 5).

## Try it

```
from isac_uav.config import SimConfig
from isac_uav.simulation.network import Network
net = Network(SimConfig())
net.pos, net.mobile_ids, net.active(1), net.active(2)
```

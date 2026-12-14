# `isac_uav/optimization/coalition.py`

Algorithm 2: which UAV serves which user (the "load").

## At a glance

| | |
|---|---|
| **Paper** | Sec. IV-B: initial preference rule, coalition game, eqs. (1), (56)–(57), Algorithm 2 |
| **Depends on** | `models/channel.py`, `models/geometry.py`; takes a `UPA` and the config |
| **Used by** | `simulation/o2d.py` (every slot), the CLI `load` command, tests |
| **Overview page** | [optimization](../../modules/optimization.html) · [API](../../api/isac_uav/optimization/coalition.html) |

## The idea in plain words

Each UAV can serve at most K<sub>max</sub> users within 100 m (horizontally). Who goes where?

* **Initial preference (fast, simple).** Every user picks the nearest UAV. If a UAV is over its
  limit, its farthest user moves to the next-nearest UAV with room, or is left unconnected.
* **Coalition game (better).** Think of each UAV with its users as a team (a "coalition"). Users take
  turns asking: "if I switch to another team, does the **total** rate of the two teams go up?" If yes,
  they switch. Every switch raises the network total, so the process must stop. It ends when no single
  switch helps any more (a stable partition).

To score a team, the game needs its rate R<sub>u</sub>(A<sub>u</sub>). Running the full beam design
(SCA-IRM) for every hypothetical switch would take hours, so a quick estimate is used: steering beams
toward the users with water-filling power (the paper's "simplified beam design").

## Storage: `assign` and `to_matrix(assign, U)`

The load is stored as an integer array `assign` of length K: `assign[k] = u` means UAV u serves user k,
and −1 means unconnected. `to_matrix` turns it into the paper's U×K 0/1 matrix P of eq. (1), if you
want to see it in that form.

## `water_filling(gains, P_total)`

**What it does.** Splits power P across users to maximise Σ log(1 + g<sub>k</sub>p<sub>k</sub>): strong
users get more, and very weak users may get none.

**Intuition.** Picture a vessel whose floor has heights 1/g<sub>k</sub>. Pour in P litres of water; each
user's power is the water depth above its floor. The loop tries "the n strongest users get power" for
n = K, K−1, … until the water level is above the n-th floor.

## `coalition_rate(uav_pos, user_pos, upa, cfg)`: R<sub>u</sub>(A<sub>u</sub>) of eq. (56)

**What it does.** The estimated total rate of one UAV serving a set of users, computed on **predicted**
positions:

1. channels from eq. (43), noise-normalised;
2. unit steering beams toward each user;
3. water-filling over the beams' own gains;
4. rates from the full SINR (9), interference included.

Returns 0 for an empty set.

## `initial_preference(user_pos, uav_pos, active, K_max, radius)`

**What it does.** The nearest-UAV rule with the overflow rule quoted in Sec. IV-B.

```
each user -> nearest active UAV within radius (or -1)
while some UAV has more than K_max users:
    its farthest user is excluded from it,
    and moves to the nearest other UAV that still has room (or -1)
```

Used in every omni slot, and in every slot by the fixed-load and feedback-based schemes.

## `coalition_game(assign, user_pos, uav_pos, active, K_max, radius, upa, cfg, rng=None, max_rounds=50)`

**What it does.** Algorithm 2. Returns the stable `assign` and the total rate after each round (`history`).

**How.**

```
R_cur[u] = R(u, members of u)                                  # line 1
repeat (one round = every user once, in random order):        # line 2
    for user k currently in coalition i:
        for every other active UAV j with room, within the radius:
            gain = R(i without k) + R(j with k) - R(i) - R(j)  # eq. (57)
        move k to the j with the largest positive gain          # lines 3-4
    stop when a round improves the total by less than eps3     # lines 5-6
```

**Watch out.** An unconnected user (i = −1) counts R<sub>i</sub> = 0, so joining any UAV with room is
attractive when it adds rate. This is how the mobile UAVs pick up users left out in slot 1
(Fig. 3b). Rates are on *predicted* positions: users that have never been detected cannot be loaded.

## Try it

```
python -m isac_uav load              # 16 users: preference, then the game round by round
python -m isac_uav load --kmax 2     # tighter limit: more unconnected users
```

## Tests and related pages

* `test_water_filling_sums_to_power`
* `test_initial_preference_respects_kmax_and_radius`
* [Results](../../guide/results.html#fig-4-sum-rate-vs-number-of-users) discusses why K<sub>max</sub> = 8 behaves like 4 here.

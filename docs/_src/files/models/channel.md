# `isac_uav/models/channel.py`

Communication: the channel to a user, the SINR it gets, and the rate that SINR allows.

## At a glance

| | |
|---|---|
| **Paper** | Sec. II-A-1 and Sec. III: eqs. (4), (5), (8), (9), (10), (43), (44) |
| **Depends on** | NumPy; takes a `UPA` object |
| **Used by** | `simulation/o2d.py`, `optimization/coalition.py`, the CLI, tests |
| **Overview page** | [models](../../modules/models.html) · [API](../../api/isac_uav/models/channel.html) |

## The idea in plain words

* **Channel h** (36 complex numbers): what happens to the signal between each UAV antenna and the
  user. At 30 GHz with a clear line of sight it is just the steering vector, scaled down by the
  distance (path loss) and rotated by the travel phase.
* **SINR** (signal-to-interference-plus-noise ratio): useful power divided by everything else.
  A UAV serving several users sends several beams at once, and each user also hears the beams meant
  for the others. That is the **interference**. Different UAVs use different frequency bands (FDMA),
  so there is no interference *between* UAVs.
* **Rate**: Shannon's formula log<sub>2</sub>(1 + SINR), in bits per second per hertz (bps/Hz).
  Doubling the SINR adds about 1 bps/Hz when the SINR is high.

## `path_loss_db(fc_ghz, d_m, eta=1.0)`: eq. (5)

**What it does.** The free-space loss in dB: 32.4 + 20 log<sub>10</sub> f<sub>c</sub>[MHz] + 20η log<sub>10</sub> d[km].

**Watch out.** At d = 1 m and 30 GHz this gives 61.94 dB. That is exactly Table III's α = −61.9 dB, a
useful check that the units (MHz, km) were read correctly. The simulation uses `cfg.alpha` directly;
this function exists to verify the table value.

## `los_channel(upa, alpha, wavelength, theta, phi, d)`: eqs. (4) and (43)

**What it does.** h = √α / d · e<sup>j2πd/λ</sup> · a(θ, φ).

**In.** Angles (rad) and distance (m). **Out.** Complex array (M,), or (K, M) for arrays of users.

**Watch out.** The same function gives two different things depending on its inputs:

* with the **true** angles and distance it is eq. (4), the real channel, used to **score** the rate;
* with the **predicted** ones (from the tracker) it is eq. (43), the channel the UAV **believes**
  in, used to **design** the beams.

Keeping those two apart is the heart of the paper.

## `omni_sinr(alpha, p_u, d, K_u, noise)`: eq. (8)

**What it does.** The SINR in the omnidirectional slot (slot 1 of every frame). There are no beams yet:
each of the K<sub>u</sub> users of a UAV gets p<sub>u</sub>/K<sub>u</sub> of the power, and the other
K<sub>u</sub>−1 streams interfere.

```
sig = alpha * p_u * d**-2 / K_u
SINR = sig / (alpha * p_u * (K_u - 1) * d**-2 / K_u + noise)
```

**Watch out.** The paper writes α<sub>0</sub>²; we read it as α (the channel carries √α).
With more than one user, the SINR can never exceed 1/(K<sub>u</sub>−1), however strong the signal.
This is why the omni slot has a low rate (the dips in Figs. 6 and 8).

## `directional_sinr(H, W_vecs, noise)`: eq. (9)

**What it does.** The SINR of every user of one UAV when beams are used.

**In.** `H`: channels as rows, shape (K, M). `W_vecs`: beams as rows, shape (K, M), in the same user
order. `noise`: σ² (use 1.0 if `H` is already divided by σ, as the optimiser does).
**Out.** SINR per user, shape (K,).

**How.**

```
G = |H.conj() @ W_vecs.T|**2      # G[k, i] = power of beam i at user k
sig    = diag(G)                  # own beam
interf = G.sum(axis=1) - sig      # everyone else's beams
SINR   = sig / (interf + noise)
```

## `rate(sinr)`: eqs. (10) and (44)

`log2(1 + sinr)`, element-wise.

## Try it

```
from isac_uav.models.channel import path_loss_db, omni_sinr, rate
path_loss_db(30.0, 1.0)                 # 61.94 dB
rate(omni_sinr(1.0, 1.0, 1.0, 4, 1e-9)) # ~0.42 bps/Hz: 4 users, almost no noise, still capped at SINR 1/3
```

## Tests and related pages

* `test_path_loss_matches_table_iii`
* `test_sinr_single_user_is_snr`: with one user, SINR = SNR, both for (8) and for (9).
* Next: [sensing.py](sensing.html): the same beams, seen as radar.

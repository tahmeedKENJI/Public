# `isac_uav/models/sensing.py`

Sensing: how strong a user's radar echo is, and therefore how accurately the UAV can measure where
the user is and how it moves.

## At a glance

| | |
|---|---|
| **Paper** | Sec. II-B-2: eqs. (12)–(24) and the measurement model (13)–(14) |
| **Depends on** | NumPy, `config.C_LIGHT`; takes a `UPA` object |
| **Used by** | `simulation/o2d.py` (`Simulator._sense`), the CLI, tests |
| **Overview page** | [models](../../modules/models.html) · [API](../../api/isac_uav/models/sensing.html) |

## The idea in plain words

In ISAC the communication signal doubles as a radar pulse. It bounces off the user and comes back to
the UAV, and from the echo the UAV measures four things:

| Measured | Gives | Symbol in the paper → in the code |
|---|---|---|
| angle of arrival (two angles) | direction | θ̂, φ̂ → same |
| round-trip delay | distance | τ → range r = cτ/2 |
| Doppler shift | speed along the line of sight | μ → radial velocity v<sub>r</sub> = λμ/2 |

**How accurate is a measurement?** The **Cramér–Rao lower bound (CRLB)** is the smallest error
variance any unbiased estimator can reach. The paper assumes the measurements reach it, so:

> stronger echo (higher SNR) → smaller CRLB → smaller measurement error → tighter tracking → narrower beams → higher rate.

That chain is the whole point of sensing in this paper. Two SNRs appear:

* **SNR0**, eq. (15): the echo power per receive antenna. It depends on how much transmit power the
  UAV's beams point at the user, and with omni transmission that is much less.
* **SNR1**, eq. (17): after the UAV combines its 36 receive antennas toward where it *thinks* the user
  is. A good guess gains up to ×36; a bad guess gains less.

## `reflection_coeff(beta, d)`

g = √β / d². Radar loses power twice (out and back), hence d² in amplitude (d⁴ in power), against d
for communication.

## `snr0_omni(p, g, noise)` and `snr0_directional(upa, g, theta, phi, W_vecs, noise)`: eq. (15)

**What it does.** Echo SNR per antenna.

* Omni: p |g|² / σ².
* Directional: |g|² Σ<sub>i</sub> |a<sup>H</sup>(θ, φ) w<sub>i</sub>|² / σ². The user is illuminated by
  **all** beams of its UAV, including the ones meant for other users (their side lobes).

**Watch out.** If the UAV transmits no beams (`W_vecs` empty), the directional SNR is 0 and the user is
not sensed in that slot. Under the feedback-based benchmark the simulator multiplies SNR0 by 0.1.

## `snr1(upa_rx, snr0, theta_est, phi_est, theta, phi)`: eq. (17)

**What it does.** SNR0 × |b<sup>H</sup>(estimated) b(true)|² / M<sub>r</sub>. The receive beam b is
steered at the predicted direction; the closer the prediction, the closer the factor is to M<sub>r</sub> = 36.

## `crlb_angles(theta, phi, n_sam, Mr, snr0)`: eqs. (19)–(22)

**What it does.** The 2×2 covariance of the (θ, φ) measurement.

**How.**

1. The array actually estimates two **spatial frequencies**, a = π sinθ cosφ and b = π sinθ sinφ.
   Their CRLB is C = 6 / (N<sub>sam</sub>² M<sub>r</sub> SNR0) (eq. 19).
2. θ and φ are functions of (a, b) (eq. 20). For small errors, a linear approximation carries the
   variance over: Σ = J (C·I) J<sup>T</sup> with J = ∂(θ, φ)/∂(a, b) (eq. 21).

```
C   = 6.0 / (n_sam**2 * Mr * snr0)
rho = hypot(a, b);   root = sqrt(pi**2 - rho**2)
J   = [[-a/(rho*root), -b/(rho*root)],      # d theta / d(a, b)
       [-b/rho**2,      a/rho**2     ]]     # d phi   / d(a, b)
return J @ (C*I) @ J.T
```

**Watch out.** For ground users θ = π − arcsin(ρ/π). The sign flip changes the sign of a derivative but
not the variance. N<sub>sam</sub> = 256 is the calibrated `[ASSUMED]` value.

## `crlb_delay(bandwidth, chi)`, `crlb_doppler(slot_T, fs, chi)`: eqs. (23)–(24)

Variances of τ and μ. χ = SNR1 · ΔT · B<sub>bw</sub> is the SNR after matched filtering. More
bandwidth gives finer range; a longer observation gives finer Doppler.

## `measurement_covariance(cfg, theta, phi, snr0_val, snr1_val)`: Q<sub>m</sub> of eq. (28)

**What it does.** Builds the 4×4 covariance R the EKF needs, in the units the code uses
(θ, φ in rad; range in m; radial velocity in m/s):

```
R[:2,:2] = crlb_angles(...)
R[2,2]   = max((c/2)**2  * crlb_delay(...),   min_sigma_range**2)   # floor 1 mm
R[3,3]   = max((lambda/2)**2 * crlb_doppler(...), min_sigma_vr**2)  # floor 1 mm/s
```

**Watch out.** The range and Doppler CRLBs come out at about 1e-5 m, which is so precise that the
filter becomes numerically stiff. The floors (an `[ASSUMED]` value) keep it stable without affecting
the angles, which are what matter for the beams.

## `true_measurement(theta, phi, d, v, phiv)`, `draw_measurement(rng, m_true, R)`: eqs. (13)–(14)

**What it does.** The noise-free measurement (θ, φ, d, v sinθ cos(φ − φ<sub>v</sub>)), and then a
noisy one, m + N(0, R). The last entry is the user's speed projected on the line of sight: the
Doppler measures only that component.

## Try it

```
python -m isac_uav sensing
```

It prints, for the Fig. 7 user, every quantity above for an omni echo and for a directional one. The
directional echo is about 15 dB stronger, so the angle error drops from about 2° to about 0.3°.

## Tests and related pages

* `test_crlb_calibration_reproduces_fig7_slot1`: the omni echo gives a 99 % ellipse of ≈ 0.1 rad (Fig. 7a).
* Next: [tracking/evolution.py](../tracking/evolution.html): how a state turns into a predicted measurement.

# `isac_uav/plotting/figures.py`

Drawing Figs. 3–9 from cached results.

## At a glance

| | |
|---|---|
| **Paper** | Sec. V, Figs. 3–9 |
| **Depends on** | Matplotlib, `models/antenna.py` (beampatterns), `tracking/beam_coverage.py` (ellipses) |
| **Used by** | `simulation/experiments.plot_experiment`, the CLI `figure` command, the notebook |
| **Overview page** | [plotting](../../modules/plotting.html) · [results](../../guide/results.html) · [API](../../api/isac_uav/plotting/figures.html) |

## The idea in plain words

Computing and drawing are kept apart: `experiments.py` produces plain data, and this file only draws it.
You can restyle a figure and redraw it in seconds, without rerunning hours of simulation. Every function
saves a PNG to `results/figures/` and returns the Matplotlib figure.

## Shared style

* `SERIES` (8 colours) and `MARKERS` (8 shapes): series i always gets colour i and marker i. The palette
  is safe for colour-vision deficiency, and the markers keep curves distinguishable in greyscale.
* `plt.rcParams.update(...)`: light grid, no top and right spines, no legend frames, 200 dpi on save.
* `_save(fig, name)` writes `results/figures/<name>.png`.

## One function per figure

| Function | Input (from `experiments`) | What is drawn |
|---|---|---|
| `fig3(log, cfg, snapshots=None)` | `run_fig3` | three bird's-eye panels (slots 1, 2 and the last): UAVs as ×, users coloured by serving UAV, unconnected users as grey rings |
| `fig4(res, curves)` | `run_fig4_fig5` | the mean over drops of the total rate at slot 5 vs the number of users, one line per scheme |
| `fig5(res, curves, n_users=16)` | `run_fig4_fig5` (16 users) | CCDF: for each rate Γ, the fraction of users above Γ |
| `fig6(res, mobile_ids=(4, 5))` | `run_fig6` | total rate per slot with and without DP, plus the two mobile UAVs' own rates |
| `fig7(res, levels, slots)` | `run_fig7_fig9` | confidence ellipses: (a) slots 1–4 at 99 %; (b) one slot at 90/95/99 %; (c) the feedback benchmark |
| `fig8(res)` | `run_fig8` | total rate per slot for each array size |
| `fig9(res, cfg, slots=(1, 3))` | `run_fig7_fig9` | beampattern of the beam designed from slot-1 vs slot-3 sensing, with the gain at the user |

## `beampattern(w, Mx, My, el_deg, az_deg)`

**What it does.** The normalised beam gain |a<sup>H</sup>w|² / (M‖w‖²) in dB over an elevation ×
azimuth grid. 0 dB means the full array gain.

## Watch out: "slot n" in Figs. 7 and 9

The ellipse labelled "n = 1" is the covariance built from sensing up to slot 1, i.e. the one used to
design the beam of slot 2. In the code, `fig7` reads `Sigma_rad[n + 1]` and `fig9` reads
`beams[n + 1]` for that reason.

**How to read a CCDF (Fig. 5).** At x = 7 bps/Hz, the curve's height is the fraction of users who get
**more** than 7. A curve further right or higher is better. A curve that starts below 1 at x = 0 has
users at zero rate (unconnected).

## Try it

```
python -m isac_uav figure fig3 fig4 fig5 fig6 fig7 fig8 fig9
```

The PNGs appear in `results/figures/`.

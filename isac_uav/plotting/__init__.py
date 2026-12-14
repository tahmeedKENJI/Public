"""
Presentation: one function per figure of Sec. V, all in `isac_uav.plotting.figures`.

Each function takes the cached result of the matching `run_figN` in
`isac_uav.simulation.experiments`, draws it, saves a PNG to results/figures/ and returns the
Matplotlib figure, so `python -m isac_uav figure figN` redraws without recomputing.

| Function   | Figure | Shows                                                         |
|------------|--------|---------------------------------------------------------------|
| `fig3`     | 3      | UAV/user positions and links before and after load optimisation |
| `fig4`     | 4      | sum rate vs number of users, for each scheme                   |
| `fig5`     | 5      | CCDF of the per-user rate (16 users)                           |
| `fig6`     | 6      | sum rate per slot with / without direction planning            |
| `fig7`     | 7      | confidence ellipses per slot, per confidence level, vs benchmark |
| `fig8`     | 8      | sum rate per slot for 4x4, 6x6, 8x8 arrays and the benchmark     |
| `fig9`     | 9      | 3-D beampatterns for a wide and a narrow coverage ellipse        |

Colours come from a colour-vision-safe palette, and every series also has its own marker or line
style, so the figures still read in greyscale.
"""

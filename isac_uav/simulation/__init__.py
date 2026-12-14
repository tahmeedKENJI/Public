"""
The protocol over time, and the experiments: Sec. II-A (O2D frame structure) and Sec. V.

* `isac_uav.simulation.network`      UAV positions and motion history (`Network`)
* `isac_uav.simulation.o2d`          `Simulator.step()`: one slot of the omni-to-directional protocol
* `isac_uav.simulation.experiments`  one `run_figN` per figure, the on-disk cache, `run_experiment`
* `isac_uav.simulation.parallel`     process pool: UAVs (or Monte-Carlo runs) in parallel
"""

"""
What the network decides: Sec. III and IV, eqs. (43)-(57).

Problem (45) is split into three sub-problems, one module each.

* `isac_uav.optimization.sca_irm`    Algorithm 1: beamforming by SCA (47)-(51), then IRM (52)-(55)
* `isac_uav.optimization.coalition`  Algorithm 2: initial preference + coalition game (56)-(57)
* `isac_uav.optimization.direction`  Sec. IV-C: Fermat-point direction planning of mobile UAVs
"""

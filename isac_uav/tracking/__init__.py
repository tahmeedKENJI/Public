"""
What each UAV knows about each user: Sec. II-B and II-C, eqs. (11), (13)-(14), (25)-(42).

Turns noisy measurements into a prediction plus its uncertainty, and the uncertainty into the set
of directions a beam must cover.

* `isac_uav.tracking.evolution`      state-space models: static UAV (11)/(13), mobile UAV (37)/(38)
* `isac_uav.tracking.ekf`            `UserTracker`: initialisation (25)-(26), EKF (29)-(34), hand-over
* `isac_uav.tracking.beam_coverage`  confidence ellipse (35)-(36) -> coverage set O_{u,k} of (45h)
"""

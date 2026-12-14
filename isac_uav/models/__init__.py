"""
The physics of the paper: Sec. II-A and II-B, eqs. (4)-(24).

Pure functions with no time and no state: given angles, distances and beams, they return gains,
SINRs, echo SNRs and measurement covariances.

* `isac_uav.models.antenna`   uniform planar array: steering vector (6), beam gain, lag identity
* `isac_uav.models.geometry`  (theta, phi, d) <-> Cartesian (Fig. 2); theta is measured from +z
* `isac_uav.models.channel`   path loss (5), LoS channel (4)/(43), SINR (8)/(9), rate (10)
* `isac_uav.models.sensing`   echo SNR (15)/(17), CRLBs (19)-(24), noisy measurements (13)-(14)
"""

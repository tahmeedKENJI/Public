"""
Replication of Zhou et al., "Beamforming-Based Achievable Rate Maximization in ISAC System for
Multi-UAV Networking", IEEE TWC vol. 25, 2026.

The sub-packages follow the layers of the paper:

* `isac_uav.config`        Table III / Sec. V parameters, each tagged with its source
* `isac_uav.models`        Sec. II-A/B physics: array, channel, SINR, echo SNR, CRLB (eqs. 4-24)
* `isac_uav.tracking`      Sec. II-B/C knowledge: evolution models, EKF, confidence ellipses (eqs. 11, 25-42)
* `isac_uav.optimization`  Sec. III/IV decisions: SCA-IRM (Alg. 1), coalition game (Alg. 2), direction planning
* `isac_uav.simulation`    the O2D protocol slot by slot, and one experiment per figure of Sec. V
* `isac_uav.plotting`      one function per figure

Run `python -m isac_uav --help` for the command line, and open docs/index.html for the guide.
"""

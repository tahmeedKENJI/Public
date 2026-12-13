"""
State of the multi-UAV network (Sec. II-A): where the UAVs are, how they moved, and
which evolution model each one uses. Trackers query this object (see tracking/ekf.py).
"""
import numpy as np

from ..tracking.evolution import StaticUAVModel, MobileUAVModel


class Network:
    def __init__(self, cfg, mobile_join_slot=2):
        self.cfg = cfg
        xy = list(cfg.static_uav_xy) + list(cfg.mobile_uav_xy)
        self.U = len(xy)
        self.is_mobile = np.array([False] * len(cfg.static_uav_xy) + [True] * len(cfg.mobile_uav_xy))
        self.mobile_ids = [u for u in range(self.U) if self.is_mobile[u]]
        self.pos = np.array([[x, y, cfg.h] for x, y in xy], float)   # current positions
        self.mobile_join_slot = mobile_join_slot   # "Mobile UAVs join the network in the second slot"
        self._pos_hist = {}                        # slot -> (U, 3)
        self._vel_hist = {}                        # slot -> list of (v^U, phi^U) during that slot
        self._models = {"static": StaticUAVModel(cfg), "mobile": MobileUAVModel(cfg)}

    # ------------------------------------------------------------ interface used by trackers
    def uav_pos(self, u, slot):
        if slot in self._pos_hist:
            return self._pos_hist[slot][u]
        known = sorted(self._pos_hist)
        s = min(known, key=lambda k: abs(k - slot)) if known else None
        return self._pos_hist[s][u] if s is not None else self.pos[u]

    def uav_vel(self, u, slot):
        v = self._vel_hist.get(slot)
        return v[u] if v is not None else (0.0, 0.0)

    def model_for(self, u):
        return self._models["mobile" if self.is_mobile[u] else "static"]

    # ------------------------------------------------------------ bookkeeping
    def active(self, slot):
        return np.array([(not self.is_mobile[u]) or slot >= self.mobile_join_slot for u in range(self.U)])

    def snapshot(self, slot):
        self._pos_hist[slot] = self.pos.copy()

    def set_motion(self, slot, new_pos, vels):
        self._vel_hist[slot] = list(vels)
        self.pos = np.array(new_pos, float)

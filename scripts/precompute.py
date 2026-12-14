"""
Run every experiment of Section V and cache the results (results/cache/*.pkl).
Equivalent to `python -m isac_uav experiment <name>` for each name; kept for batch runs.

    python scripts/precompute.py [fig7 fig3 fig8 fig6 fig4 fig5]
    PRECOMPUTE_WORKERS=2 python scripts/precompute.py fig6     # limit the number of processes
"""
import os
import sys
import time

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))

from isac_uav.config import SimConfig
from isac_uav.simulation import experiments as X

WORKERS = int(os.environ.get("PRECOMPUTE_WORKERS", "0")) or None   # default: all cores

if __name__ == "__main__":
    cfg = SimConfig()
    for name in sys.argv[1:] or X.EXPERIMENTS:
        t = time.time()
        print(f"=== {name}", flush=True)
        X.run_experiment(name, cfg, workers=WORKERS)
        print(f"\n=== {name} done in {(time.time() - t) / 60:.1f} min", flush=True)

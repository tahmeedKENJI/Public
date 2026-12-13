"""
Run every experiment of Section V and cache the results (results/cache/*.pkl).
The notebook calls the same functions, so running this first just makes the notebook fast.

    python scripts/precompute.py [stage ...]      stages: fig7 fig3 fig8 fig6 fig4 fig5
"""
import os
import sys
import time

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))

from isac_uav.config import SimConfig
from isac_uav.simulation import experiments as X
from isac_uav.simulation.parallel import make_pool

# Monte-Carlo / horizon sizes used for the committed figures (paper values in comments)
FIG4_N_MC = 1          # paper: not stated
FIG5_N_MC = 6          # paper: 200 (Fig. 5 also reuses the 16-user drop of Fig. 4)
FIG6_SLOTS = 100       # paper: 100

WORKERS = int(os.environ.get("PRECOMPUTE_WORKERS", "0")) or None   # default: all cores

if __name__ == "__main__":
    cfg = SimConfig()
    stages = sys.argv[1:] or ["fig7", "fig3", "fig8", "fig6", "fig4", "fig5"]
    for st in stages:
        t = time.time()
        print(f"=== {st}", flush=True)
        if st == "fig7":
            X.cached("fig7_fig9", lambda: X.run_fig7_fig9(cfg))
        elif st == "fig3":
            with make_pool(WORKERS) as ex:
                X.cached("fig3", lambda: X.run_fig3(cfg, executor=ex))
        elif st == "fig8":
            X.cached("fig8", lambda: X.run_fig8(cfg, n_workers=WORKERS))
        elif st == "fig6":
            with make_pool(WORKERS) as ex:
                X.cached(f"fig6_{FIG6_SLOTS}", lambda: X.run_fig6(cfg, n_slots=FIG6_SLOTS, executor=ex))
        elif st == "fig4":
            X.cached(f"fig4_mc{FIG4_N_MC}", lambda: X.run_fig4_fig5(cfg, n_mc=FIG4_N_MC, n_workers=WORKERS))
        elif st == "fig5":
            X.cached(f"fig5_mc{FIG5_N_MC}", lambda: X.run_fig4_fig5(cfg, user_counts=(16,), n_mc=FIG5_N_MC, seed0=5000, n_workers=WORKERS))
        print(f"\n=== {st} done in {(time.time() - t) / 60:.1f} min", flush=True)

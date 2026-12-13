"""
Process-pool helpers. The paper solves each UAV's beam problem in parallel ("each UAV can act
as a computing terminal"); here the CPU cores play the role of the UAVs.

Two levels of parallelism are offered:
  * inside one simulation: pass `executor=make_pool(n)` to Simulator -> UAVs in parallel
  * across simulations (Monte Carlo): run_many(...) -> whole runs in parallel
"""
import os
from concurrent.futures import ProcessPoolExecutor


def _init_worker():
    # one BLAS thread per process, otherwise the processes fight over cores
    for var in ("OMP_NUM_THREADS", "OPENBLAS_NUM_THREADS", "MKL_NUM_THREADS"):
        os.environ[var] = "1"


def n_cpus():
    return os.cpu_count() or 1


def make_pool(n=None):
    return ProcessPoolExecutor(max_workers=n or n_cpus(), initializer=_init_worker)


def run_many(fn, jobs, n_workers=None, progress=True):
    """Run fn(job) for every job in a pool; returns results in job order."""
    results = [None] * len(jobs)
    with make_pool(n_workers) as ex:
        futures = {ex.submit(fn, j): i for i, j in enumerate(jobs)}
        done = 0
        from concurrent.futures import as_completed
        for f in as_completed(futures):
            results[futures[f]] = f.result()
            done += 1
            if progress:
                print(f"\r  {done}/{len(jobs)} runs finished", end="", flush=True)
    if progress:
        print()
    return results

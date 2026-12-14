# `isac_uav/simulation/parallel.py`

Running independent work on several CPU cores at once.

## At a glance

| | |
|---|---|
| **Paper** | Sec. IV-A: "each UAV can act as a computing terminal", so the UAVs solve their beam problems in parallel |
| **Depends on** | the standard library (`concurrent.futures`, `os`) |
| **Used by** | `simulation/experiments.py`, the CLI, the notebook |
| **Overview page** | [simulation](../../modules/simulation.html) · [API](../../api/isac_uav/simulation/parallel.html) |

## The idea in plain words

The UAVs use separate frequency bands, so each UAV's beam problem is independent of the others. Here,
CPU cores play the role of the UAVs. Separate **processes** are used rather than threads, because the
solver holds Python's interpreter lock, and threads would take turns instead of truly running together.

There are two levels:

* **inside one simulation:** pass `executor=make_pool(n)` to `Simulator`, and the UAVs of a slot are
  solved in parallel;
* **across simulations:** `run_many(fn, jobs)` runs whole independent runs side by side (the
  Monte-Carlo drops of Figs. 4, 5 and 8).

## `n_cpus()`, `make_pool(n=None)`

`make_pool` returns a `ProcessPoolExecutor` with n workers (default: all cores). Each worker is limited
to one BLAS thread (`_init_worker`), otherwise the processes compete for the same cores and everything
slows down.

Use it as a context manager, so the workers are shut down afterwards:

```
with make_pool(4) as ex:
    sim = Simulator(cfg, scheme, users, executor=ex)
    sim.run(10)
```

## `run_many(fn, jobs, n_workers=None, progress=True)`

**What it does.** Runs `fn(job)` for every job and returns the results **in job order**, even though they
finish in any order. It prints "k/N runs finished" as they come in.

**Watch out.** `fn` and each `job` are sent to another process, so they must be picklable: plain
functions defined at module level, dicts, arrays and dataclasses work; lambdas do not. That is why
`experiments.single_run` takes a single dict.

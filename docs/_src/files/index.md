# File-by-file walkthrough

One page per source file. Use them when a piece of code is unclear: find the file, then the function.

## How each page is organised

Every page follows the same pattern, so you always know where to look:

1. **At a glance**: which part of the paper the file implements, what it depends on and who uses it.
2. **The idea in plain words**: the theory you need for this file, explained without derivations.
   Skip it if you already know it.
3. **One section per function or class.** Each section has:
   * **What it does**: one or two sentences;
   * **In / Out**: the arguments and return values, with their shapes and units;
   * **How**: the key lines of code, with the paper equation next to them;
   * **Watch out**: the details that are easy to get wrong.
4. **Try it**: a few lines you can paste into Python (or a CLI command) to see the function work.
5. **Tests and related pages.**

<div class="note" markdown="1">
**Shapes notation.** `(K, M)` means a NumPy array with K rows and M columns. M = M<sub>t</sub> = 36 is
the number of antennas (6×6); K is the number of users served by one UAV; U is the number of UAVs (6).
"complex" means the array holds complex numbers. Angles are always in **radians** inside the code,
even when the paper or the CLI talks in degrees.
</div>

## Suggested order

Read them in the order of the sidebar: it follows the data from the physics up to the figures.

| Step | Files | Question answered |
|---|---|---|
| 1 | [config.py](config.html) | What are the numbers? |
| 2 | [geometry](models/geometry.html), [antenna](models/antenna.html), [channel](models/channel.html), [sensing](models/sensing.html) | What is the physics? |
| 3 | [evolution](tracking/evolution.html), [ekf](tracking/ekf.html), [beam_coverage](tracking/beam_coverage.html) | What does a UAV believe about a user, and how sure is it? |
| 4 | [sca_irm](optimization/sca_irm.html), [coalition](optimization/coalition.html), [direction](optimization/direction.html) | What does the network decide? |
| 5 | [network](simulation/network.html), [o2d](simulation/o2d.html), [parallel](simulation/parallel.html), [experiments](simulation/experiments.html) | How does it run over time, and how is each figure computed? |
| 6 | [figures](plotting/figures.html) | How is each figure drawn? |
| 7 | [cli](cli.html), [scripts](scripts.html), [tests](tests.html) | How do I run and check it? |

## The libraries the code leans on

You will meet these calls everywhere. One line each:

| Call | Means |
|---|---|
| `np.exp(1j * x)` | e<sup>jx</sup>: `1j` is Python's imaginary unit |
| `a.conj()`, `a.conj().T` | complex conjugate, conjugate transpose (the paper's ·<sup>H</sup>) |
| `A @ B` | matrix product |
| `np.outer(h, h.conj())` | the matrix h h<sup>H</sup> |
| `np.linalg.eigh(A)` | eigenvalues (ascending) and eigenvectors of a Hermitian matrix |
| `np.kron(a, b)` | Kronecker product ⊗ |
| `cp.Variable`, `cp.Parameter`, `cp.Problem(...).solve()` | CVXPY: an unknown, a number that changes between solves, an optimisation problem |
| `W >> 0` (CVXPY) | "W is positive semidefinite" (W ⪰ 0) |
| `@dataclass(frozen=True)` | a class that only holds values, which cannot be changed after creation |

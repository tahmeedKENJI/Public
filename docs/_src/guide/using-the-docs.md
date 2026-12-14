# How to use these docs

A map of the documentation and the shortest route through it for what you want to do. You never need
to read everything.

## The map in one picture

```
                        index.html   (start: the paper in five sentences)
                             |
       +---------------------+---------------------+---------------------+
       |                     |                     |                     |
     GUIDES               PACKAGES               FILES             API REFERENCE
  "why and how"     "which equation is    "what does this     "exact signatures"
                         where"               code do"
  7 pages,            1 page per          1 page per file,    generated from the
  read once           folder              function by         code: every class
                                          function            and function
```

The four branches go from **broad to narrow**. Each page links one level down, so you can always
drill in and never need to come back up through the tree.

| Branch | Read it when | Depth | Typical time |
|---|---|---|---|
| **Overview** (Home) | first visit | the whole project, no detail | 5 min |
| **Guides** | you want the reasons, the run order, or how the results compare | one topic per page | 10–20 min each |
| **Packages** | you have a paper equation and want the function that implements it | equation → function tables | 5–10 min each |
| **Files** | a piece of code is unclear | every function: idea, inputs/outputs, key lines, pitfalls | 5–15 min each |
| **API reference** | you need the exact arguments or want to see the source | complete, terse | look-up |

## Routes by goal

### "I have 15 minutes and want the big picture"

1. [Home](../index.html): the five sentences and the file tree.
2. [Execution flow](execution-flow.html): just the diagram of `step()`.
3. [Results](results.html): the summary table at the top.

### "I'm reading the paper and want to see section X in code"

1. [Reading guide](reading-guide.html), the table "Pass 2: the reading order": it gives, per paper
   section, the file and the command to run.
2. The matching **Packages** page: find the equation number in its tables.
3. The function's section in **Files** for the details.

### "This piece of code confuses me"

1. Open **Files** → the file. The sidebar lists every function of that page.
2. Read "The idea in plain words" if the theory is the obstacle, or jump to the function if the code is.
3. Run the "Try it" lines and look at the actual values.
4. Still stuck: the **API reference** page of that module has a "View Source" button under every function.

### "I don't understand a concept (Kalman filter, CRLB, SCA, ...)"

The "idea in plain words" sections explain each concept where it is used:

| Concept | Where |
|---|---|
| steering vector, beam gain | [antenna.py](../files/models/antenna.html) |
| SINR, rate, interference | [channel.py](../files/models/channel.html) |
| radar echo SNR, CRLB | [sensing.py](../files/models/sensing.html) |
| state, evolution and measurement models | [evolution.py](../files/tracking/evolution.html) |
| Kalman filter (predict / update) | [ekf.py](../files/tracking/ekf.html) |
| confidence ellipse, chi-square | [beam_coverage.py](../files/tracking/beam_coverage.html) |
| non-convexity, SDR, SCA, rank minimisation | [sca_irm.py](../files/optimization/sca_irm.html) |
| coalition game, water-filling | [coalition.py](../files/optimization/coalition.html) |
| Fermat point | [direction.py](../files/optimization/direction.html) |
| frames, slots, omni vs directional | [o2d.py](../files/simulation/o2d.html) |
| CCDF (Fig. 5) | [figures.py](../files/plotting/figures.html) |

### "I want to run things"

1. [Setup & command line](cli.html): environment setup, then the commands in order.
2. The README has the same commands with what each one prints.
3. [scripts](../files/scripts.html) for the long runs and the notebook.

### "A result disagrees with the paper"

1. [Results](results.html): the figure's section says what we got and why it differs.
2. [Assumptions & deviations](assumptions.html): "Things to suspect first".
3. The file pages of the suspects (usually [sensing.py](../files/models/sensing.html) and
   [sca_irm.py](../files/optimization/sca_irm.html)).

### "I want to change or extend the code"

1. [Architecture](architecture.html): which layer the change belongs in.
2. The file page of what you change, then [tests](../files/tests.html): add a test for your claim.
3. If you add a page to these docs: [scripts → build_docs.py](../files/scripts.html#build-docs-py).

## Getting around

* **The panel on the left** is the whole tree. Open a branch to see its pages, open a page to see its
  sections. The section you are reading is highlighted. **⌂ Home** is always at the top.
* **Hide the panel** with **«** or the `\` key; bring it back with **☰** (or `\` again).
* **Appearance** (theme, font, text size) is in the dropdown at the top of the panel.
* The panel and the appearance follow you from page to page and into new tabs.
* **Searching.** Use your browser's find (Ctrl+F / ⌘F) inside a page. To search the code itself, look
  for the equation number: every implementing line carries a comment such as `# eq. (17)`.

## What you can safely skip

* The API reference, unless you need an exact signature: the Files pages cover the same code in words.
* "Lag sums" in [antenna.py](../files/models/antenna.html) and the speed-up notes in
  [sca_irm.py](../files/optimization/sca_irm.html): they make the code faster without changing the maths.
* [parallel.py](../files/simulation/parallel.html), [cli.py](../files/cli.html) and
  [scripts](../files/scripts.html): plumbing, useful only when running or changing things.

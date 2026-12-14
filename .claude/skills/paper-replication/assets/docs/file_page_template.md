# `{{PKG}}/<layer>/<file>.py`

One sentence: what this file is for, in the reader's terms.

## At a glance

| | |
|---|---|
| **Paper** | Sec. X, eqs. (a)–(b) |
| **Depends on** | the modules it imports |
| **Used by** | the modules that import it (check with grep, not memory) |
| **Overview page** | [layer](../../modules/<layer>.html) · [API](../../api/{{PKG}}/<layer>/<file>.html) |

## The idea in plain words

The theory this file needs, without derivations. Short paragraphs or bullets; one intuition per concept.
Say why it matters for the paper's goal.

## `function_name(arg1, arg2)`: eq. (N)

**What it does.** One or two sentences.

**In.** Arguments with types, shapes (e.g. `(K, M)` complex) and units.
**Out.** Return values, likewise.

**How.**

```
the few key lines, with the paper's symbols in comments
```

**Watch out.** Conventions, units, typos fixed, numerical traps.

## Try it

```
from {{PKG}}.<layer>.<file> import function_name
function_name(...)        # what it prints, verified by running it
```

## Tests and related pages

* the tests that cover this file
* Next: the file a reader should go to next

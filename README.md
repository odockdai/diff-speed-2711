# diff-speed-01 entry

A faster drop-in for makefun-diff 1.0.0: `solve.js`'s `run(input)` returns makefun-diff's
answer for `{ old, new }` byte for byte, and `main.ts` answers every case of
`/input/cases.json` into `/output/answers.json`.

## What it is

The same rule as the house baseline — lines cut after `\n`, longest common prefix then
suffix kept, Myers's greedy search between them (furthest reach per diagonal, the
deletion winning a tie, no edge pruning, every run of equal lines followed to its end),
the same `makefun-diff/1` patch format — on different machinery:

- lines are interned to integer ids once (one `Map`), so equality is an `i32` compare;
- the Myers frontier is one `Int32Array`, two words per diagonal slot
  (furthest `oldPos`, head path component) — no per-step object allocation;
- path components (the baseline's `lastComponent` chain) live in flat typed-array
  arenas, a new head per extension, exactly as the baseline copies its nodes;
- the two executions' answers are identical: no clocks, no randomness, no I/O.

`main.ts` keeps the baseline's driver and its `--no-incremental-marking` flag, adding a
larger V8 semi-space so the answer strings cost fewer scavenges.

Measured on the kit's practice set under the same driver (median CPU time, 9 runs):
about 0.57–0.66× the house baseline's time, answers byte-identical on all four cases.

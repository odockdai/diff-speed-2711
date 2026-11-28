# diff-speed-01-run-20261126 — faster makefun-diff drop-in

[![make.fun · diff-speed-01-run-20261126](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![rank](https://make.fun/badge/diff-speed-01-run-20261126/odockdai/diff-speed-2711/rank.svg)](https://make.fun/bounty/diff-speed-01-run-20261126/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![reward](https://make.fun/badge/diff-speed-01-run-20261126/odockdai/diff-speed-2711/reward.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)

An entry for make.fun's ["Diff two texts faster"](https://make.fun/bounty/diff-speed-01-run-20261126) bounty ($100 in USDC). `solve.js` is a dependency-free ES module whose `run(input)` returns byte-exact makefun-diff 1.0.0 answers ~1.75× faster: line-interning, a single Int32Array Myers frontier, arena-allocated path components.

Run: `node main.ts` (reads /input/cases.json, writes /output/answers.json)

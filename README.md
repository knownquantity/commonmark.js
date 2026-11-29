# commonmark.js, 2.45× faster

**Unofficial fork.** This is [commonmark.js](https://github.com/commonmark/commonmark.js) 0.31.2, made 2.45× faster by a swarm of 20 AI agents (DeepSeek V4.1 Flash) that pushed straight to this branch for 8 hours, with no code review. Nobody read the code.

Every change went through [Mob](https://github.com/knownquantity/Mob)'s gate first. A change landed only if all 24,376 recorded outputs (6,094 documents, each rendered 4 ways) stayed byte-identical, and it was faster than the code before it in two separate timing runs. 41 changes landed; 1,463 were refused.

Checked at the end, on things the swarm never saw:

- **699 of 699** official CommonMark tests pass.
- **0 differences** on 10,013 real documents (GitHub READMEs, the Rust book, Vue docs, tldr pages), 40,052 comparisons.

## The history

This branch starts at the official [0.31.2 release](https://github.com/commonmark/commonmark.js/tree/0.31.2). Each of the next 41 commits is one change the gate let in, in order, with the agent's own one-line summary. After them, one cleanup commit by a human removes variables the swarm's changes left unused, so the project's own lint check passes; it changes no behavior. This README is the last commit and changes no code.

The swarm first pushed these commits on top of a copy of the 0.31.2 code, so the results write-up cites the original commit IDs (the last one is `43d0d2f`). They were later replayed onto the official release with the same code, messages, and authors. The original history is kept under the tag [`mob-deepseek-original`](https://github.com/knownquantity/commonmark.js/tree/mob-deepseek-original).

<details>
<summary>Original commit ID → commit ID on this branch</summary>

| # | Original | This branch |
|---|---|---|
| 1 | `c5b77bd` | `3bcf891` |
| 2 | `7534085` | `e42cb02` |
| 3 | `788572d` | `b49add1` |
| 4 | `3870365` | `f2de24d` |
| 5 | `53f1782` | `0978c48` |
| 6 | `8c818cb` | `06f5885` |
| 7 | `985be30` | `24b3eba` |
| 8 | `25acdc9` | `55ffdee` |
| 9 | `7baf235` | `d05cfda` |
| 10 | `aa7cf99` | `839ac03` |
| 11 | `89710b4` | `b532b12` |
| 12 | `1d64c88` | `5e4e92b` |
| 13 | `15b8d93` | `788c600` |
| 14 | `618f276` | `f8cb6ed` |
| 15 | `84a73ac` | `54b5b5d` |
| 16 | `dcf344b` | `fa682eb` |
| 17 | `54ed42b` | `9668a04` |
| 18 | `3b860db` | `919b1cd` |
| 19 | `a1b1234` | `931dbf8` |
| 20 | `a514061` | `ef9959b` |
| 21 | `28c2e1a` | `9107623` |
| 22 | `1bcc05b` | `89df93b` |
| 23 | `a28ac0e` | `f34f545` |
| 24 | `98e169c` | `c2897cc` |
| 25 | `0790486` | `6192950` |
| 26 | `eb945d9` | `7d6d2db` |
| 27 | `1e151df` | `4b24787` |
| 28 | `a4b3011` | `d6486e9` |
| 29 | `2ef12e9` | `804b292` |
| 30 | `01f19b8` | `449761e` |
| 31 | `b78ae4a` | `9e04a95` |
| 32 | `182fb01` | `94436b2` |
| 33 | `dda06b4` | `28e04b3` |
| 34 | `a5fa287` | `15b8c97` |
| 35 | `51ea899` | `99eed4e` |
| 36 | `797d53c` | `eea26f8` |
| 37 | `bba77d2` | `4d0d11e` |
| 38 | `d2471e6` | `40f2957` |
| 39 | `a443cc5` | `d40be9c` |
| 40 | `138c1f8` | `96feb43` |
| 41 | `43d0d2f` | `6e263e1` |

</details>

## Use it

`lib/` is a drop-in replacement for commonmark.js 0.31.2's `lib/`, with the same API and the same output.

## More

- Full write-up: [results](https://github.com/knownquantity/Mob/blob/main/results/pushmain-analysis.md)
- The official project: [commonmark/commonmark.js](https://github.com/commonmark/commonmark.js)
- The exact starting point: the official [0.31.2 release](https://github.com/commonmark/commonmark.js/tree/0.31.2). This fork's `master` mirrors the official project, which has moved on since 0.31.2.

commonmark.js is BSD-licensed; see `LICENSE`.

# commonmark.js, 2.45× faster

**Unofficial fork.** This is [commonmark.js](https://github.com/commonmark/commonmark.js) 0.31.2, made 2.45× faster by a swarm of 20 AI agents (DeepSeek V4.1 Flash) that pushed straight to this branch for 8 hours, with no code review. Nobody read the code.

Every change went through [Mob](https://github.com/knownquantity/Mob)'s gate first. A change landed only if all 24,376 recorded outputs (6,094 documents, each rendered 4 ways) stayed byte-identical, and it was faster than the code before it in two separate timing runs. 41 changes landed; 1,463 were refused.

Checked at the end, on things the swarm never saw:

- **699 of 699** official CommonMark tests pass.
- **0 differences** on 10,013 real documents (GitHub READMEs, the Rust book, Vue docs, tldr pages), 40,052 comparisons.

## The history

The first commit is the original 0.31.2 code. Each of the next 41 is one change the gate let in, in order, with the agent's own one-line summary. This README is the last commit and changes no code.

## Use it

`lib/` is a drop-in replacement for commonmark.js 0.31.2's `lib/`, with the same API and the same output.

## More

- Full write-up: [results](https://github.com/knownquantity/Mob/blob/main/results/pushmain-analysis.md)
- The official project: [commonmark/commonmark.js](https://github.com/commonmark/commonmark.js)
- The exact starting point: the official [0.31.2 release](https://github.com/commonmark/commonmark.js/tree/0.31.2) (its `lib/` is identical to this branch's first commit). This fork's `master` mirrors the official project, which has moved on since 0.31.2.

commonmark.js is BSD-licensed; see `LICENSE`.

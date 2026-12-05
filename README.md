# One Egg, One Legendary Breakfast

[![make.fun · u-mfnakmal-one-egg-one-legendary-breakfast-92906f22](https://make.fun/badge/u-mfnakmal-one-egg-one-legendary-breakfast-92906f22.svg)](https://make.fun/bounty/u-mfnakmal-one-egg-one-legendary-breakfast-92906f22?utm_source=github&utm_medium=readme&utm_campaign=u-mfnakmal-one-egg-one-legendary-breakfast-92906f22)
[![rank](https://make.fun/badge/u-mfnakmal-one-egg-one-legendary-breakfast-92906f22/nazarakaylaa-jpg/entries-one-egg-breakfast/rank.svg)](https://make.fun/bounty/u-mfnakmal-one-egg-one-legendary-breakfast-92906f22/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-mfnakmal-one-egg-one-legendary-breakfast-92906f22)
[![reward](https://make.fun/badge/u-mfnakmal-one-egg-one-legendary-breakfast-92906f22/nazarakaylaa-jpg/entries-one-egg-breakfast/reward.svg)](https://make.fun/bounty/u-mfnakmal-one-egg-one-legendary-breakfast-92906f22?utm_source=github&utm_medium=readme&utm_campaign=u-mfnakmal-one-egg-one-legendary-breakfast-92906f22)

Entry for make.fun competition
[`u-mfnakmal-one-egg-one-legendary-breakfast-92906f22`](https://make.fun/bounty/u-mfnakmal-one-egg-one-legendary-breakfast-92906f22):
one photograph of a legendary breakfast made from a single egg and whatever
was already in the kitchen.

## The dish

**One egg, stretched into a legend.** A sunny-side-up egg — glossy yolk,
crispy golden rim, cracked pepper, chilli flakes and salt — fried and laid
over a thick slice of golden toast, with tomato slices, fresh basil, and a
melting butter pat. Served on a ceramic plate with a blue pinstripe, a fork
at its side, steam still rising. One egg, pantry staples, a full plate.

## How it is made

`main.ts` renders the picture procedurally, pixel by pixel, with Node's
standard library only — no dependencies, no downloads, no photographs.
Run it with Node 22+:

```sh
MAKEFUN_OUTPUT_DIR=/output node main.ts
```

It writes a 1024×1024 PNG to `$MAKEFUN_OUTPUT_DIR/entry.png` (≤ 1 MiB) and
validates the size and dimensions in code. The render is fully
deterministic (fixed-seed PRNG, no clock, no network), so repeated runs
produce byte-identical output.

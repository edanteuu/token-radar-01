# token-radar-01

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/edanteuu/token-radar-01/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/edanteuu/token-radar-01/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

Launch Radar v3 ranks the 198 snapshot protocols that record no token yet by implied value: a launch value from a size curve plus category premium, fitted on 95 dated priced comps, times survival odds from a logistic model on 351 dated peers. Every term in both models is kept only if it improves two held-out tests — leave-one-out and a two-window walk-forward for value (final: walk-forward median miss ×2.24, leave-one-out ×2.78, 54% of held-out caps within ×3), 10-fold Brier for odds (final 0.194, 70% called right) — and survives a 400-refit bootstrap sign-hold; a placebo control (another comp's growth, 10 rotations) fails and is shown rejected. Printed P25–P75 ranges come from the signed leave-one-out residuals and cover 49% of held-out caps (stated 50%). All 758 snapshot protocols land in exactly one of 8 ledger lanes, the watchlist is covered 40/40, and every row is recomputed in the browser from the same model file, sealed by checksum against `main.ts`. Farm verdicts are deposit-netted: 27 of 198 rows clear a $5,000 deposit at a 7% drop share after chain fees and a 4% T-bill hurdle over 84 days, each with a 10-step plan, break-evens, and a dated exit rule.

## Run it

```sh
MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot>
```

Node 22, standard library only. Deterministic: the same snapshot gives the same bytes out.

---

<sub>Entered on [make.fun](https://make.fun/?ref=edanteuu&utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>

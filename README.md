# token-radar-01

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/edanteuu/token-radar-01/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/edanteuu/token-radar-01/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

Launch Radar v4 ranks the 198 snapshot protocols that record no token yet by implied value: a launch value from a size curve plus category premium, fitted on 95 dated priced comps, times two-year launch odds — the fitted chance a peer like this one records a token within two more years, given none so far — from a logistic model on 351 dated peers. Every term in both models is kept only if it improves two held-out tests: value (walk-forward median miss ×2.24 vs ×4.03 flat, leave-one-out ×2.78, sign held in ≥90% of 400 refits) and odds (10-fold Brier 0.191, walk-forward 0.238 vs 0.333 base); a placebo control for value and a peer-growth control for odds both fail and are shown rejected. Printed P25–P75 ranges cover 49% of held-out caps (stated 50%), P10–P90 covers 79% (stated 80%). All 758 snapshot protocols land in exactly one of 9 ledger lanes — 40 watchlist, 20 off-list at half odds, 138 early — the watchlist is covered 40/40, and every row is recomputed in the browser, sealed by checksum against `main.ts`. Farm verdicts are deposit-netted at a $5,000 ticket: 6 ROBUST and 87 FARM of 198 after chain fees and a 4% T-bill hurdle over 84 days, each with a named 10-step plan carrying day, cost, time and transaction counts, break-evens, and a dated exit rule.

## Run it

```sh
MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot>
```

Node 22, standard library only. Deterministic: the same snapshot gives the same bytes out.

---

<sub>Entered on [make.fun](https://make.fun/?ref=edanteuu&utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>

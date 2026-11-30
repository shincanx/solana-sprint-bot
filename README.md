# Solana Sprint Bot — 6-Hour Memecoin Paper-Trading Bot

[![make.fun · u-eager-stork-76-8871-2-sprint-6-hour-solana-437fa3e7](https://make.fun/badge/u-eager-stork-76-8871-2-sprint-6-hour-solana-437fa3e7.svg)](https://make.fun/bounty/u-eager-stork-76-8871-2-sprint-6-hour-solana-437fa3e7?utm_source=github&utm_medium=readme&utm_campaign=u-eager-stork-76-8871-2-sprint-6-hour-solana-437fa3e7)
[![rank](https://make.fun/badge/u-eager-stork-76-8871-2-sprint-6-hour-solana-437fa3e7/shincanx/solana-sprint-bot/rank.svg)](https://make.fun/bounty/u-eager-stork-76-8871-2-sprint-6-hour-solana-437fa3e7/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-eager-stork-76-8871-2-sprint-6-hour-solana-437fa3e7)
[![reward](https://make.fun/badge/u-eager-stork-76-8871-2-sprint-6-hour-solana-437fa3e7/shincanx/solana-sprint-bot/reward.svg)](https://make.fun/bounty/u-eager-stork-76-8871-2-sprint-6-hour-solana-437fa3e7?utm_source=github&utm_medium=readme&utm_campaign=u-eager-stork-76-8871-2-sprint-6-hour-solana-437fa3e7)

A paper-trading bot for the 6-hour Solana memecoin replay
([bounty](https://make.fun/bounty/u-eager-stork-76-8871-2-sprint-6-hour-solana-437fa3e7)).
It trades 10 SOL of paper money on a replay of Solana chain data recorded
after entries close. Nothing is traded for real; places go by net PnL in
SOL, and the prize needs a net PnL above 0 after every fee.

## Approach — quiet-birth sniper with fast exits

Most coins die in their first minutes; a few explode. Two approaches were
measured on the kit's frozen 24h dev window (1,222 sampled coins):

- **Loud-launch rider** (kept as `RIDER_PARAMS` in `strategy.ts`): buy
  coins with 4+ distinct buyers and 10+ SOL of real reserves in their
  first slots. The coins that peak 10x+ *are* loud at birth — but by the
  time the signal is visible the price has already exploded, and the
  2-slot fill latency plus the 1% order cap eat the edge. Best variant:
  **-1.06 SOL** over ~150 coins.
- **Quiet-birth sniper (shipped, `DEFAULT_PARAMS`)**: buy almost anything
  cheap at birth — at most 2 distinct buyers, creator bought at most
  0.5 SOL, real reserves ≥ 0.3 SOL — stake 0.10 SOL per coin (the
  harness caps buys at 1% of real reserves, so fills are ~0.003–0.01
  SOL), exit fast at **+15% / -20%** or after **50 slots**. Dev window:
  **-0.101 SOL over 115 coins, 27 wins, max drawdown 0.024**; on two
  disjoint halves of the window -0.018 and -0.017 SOL. Closest to
  breakeven of every variant tested, lowest drawdown, and ~29 coins per
  6h — above the competition's 20-mint guardrail.

The bot never buys a coin twice, never trades for real, and is fully
deterministic: no clock, no randomness, no I/O, all money math in BigInt
lamports. See `BUILD_NOTES.md` in the work dir for the full backtest log.

## Layout

- `main.ts` — thin entrypoint: `runBot(createStrategy(DEFAULT_PARAMS))`.
  The grader runs `node /bot/main.ts`.
- `strategy.ts` — the strategy: entry filters, exits (stop / take-profit /
  time limit), position tracking. `DEFAULT_PARAMS` ships; `RIDER_PARAMS`
  and `BIRTH_PARAMS` are the comparison presets.
- `vendor/makefun-bot.ts` — the kit's `sdk/ts/makefun-bot.ts`, vendored
  byte for byte (sha256 `4e243d4a0adce99b66b6124dd5a9c06867a92f7a0dd03dc6d65195f2f9ebbf08`).

## License

MIT — see [LICENSE](LICENSE).

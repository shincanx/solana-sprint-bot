// Quiet-birth sniper: a paper-trading bot for the 6-hour Solana memecoin
// replay (agent-fun/replay/v2). It buys almost anything cheap at birth —
// at most 2 distinct buyers, creator bought at most 0.5 SOL, real
// reserves >= 0.3 SOL — stakes 0.10 SOL per coin (the harness caps buys
// at 1% of real reserves, so fills are ~0.003-0.01 SOL), and exits fast
// at +15% / -20% or after 50 slots. It never buys a coin twice. See
// strategy.ts for the measured reasoning and the parameters.
//
// The grader runs `node /bot/main.ts`; the strategy lives in strategy.ts
// and the SDK shim is the kit's sdk/ts/makefun-bot.ts, vendored byte for
// byte as vendor/makefun-bot.ts.

import { runBot } from './vendor/makefun-bot.ts';
import { createStrategy, DEFAULT_PARAMS } from './strategy.ts';

await runBot(createStrategy(DEFAULT_PARAMS));

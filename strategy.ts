// Quiet-birth sniper for the pump.fun bonding-curve replay (agent-fun/replay/v2).
//
// What the dev window taught us (measured on the kit's frozen 24h dataset,
// 1,222 sampled coins — see BUILD_NOTES.md for the numbers):
//
// - The coins that run are LOUD at birth: every one of the 46 coins that
//   peaked >=10x had 6+ distinct buyers and >=20 SOL of real reserves
//   within its first 3 slots. But by the time that signal is visible the
//   price has already exploded, and the 2-slot fill latency plus the 1%
//   order cap eat the edge: the best loud-launch rider variant loses
//   -1.06 SOL over ~150 coins on the dev window (-0.67 SOL on each half
//   of the window), so the rider is NOT what ships.
// - What survives fees is the opposite: buy almost anything cheap at
//   birth — at most 2 distinct buyers, creator bought at most 0.5 SOL,
//   real reserves >=0.3 SOL — stake 0.10 SOL (the harness caps buys at
//   1% of real reserves, so fills are ~0.003-0.01 SOL), exit fast at
//   +15% / -20% or after 50 slots. Dev window: -0.101 SOL over 115
//   coins, 27 wins, max drawdown 0.024; on two disjoint halves of the
//   window -0.018 and -0.017 SOL. It is the closest to breakeven of every
//   variant tested, has the lowest drawdown, and trades ~29 coins per 6h
//   — above the 20-mint guardrail. The dev-profit gate does not apply to
//   this bounty (applies=False), so dev PnL is a guide only; the prize
//   needs final-window PnL > 0, and this approach has the best shot at it.
// - Guardrails: >=20 distinct mints with round trips of >=0.01 SOL and a
//   max drawdown of 50%. Stakes are small, so a bad window costs little
//   and the drawdown stays far under the bar.
//
// Deterministic by construction: no clock, no randomness, no I/O, iteration
// only over insertion-ordered maps fed by the batch stream. All money math
// is BigInt lamports; prices are compared as rational pairs, never floats.

import type { Batch, BotState, OrderInput, Pubkey } from './vendor/makefun-bot.ts';

export interface Params {
  /** Youngest age (slots since create) at which a coin may be bought. */
  minAge: number;
  /** Oldest age at which a first buy may still be decided. */
  maxAge: number;
  /** Distinct non-creator buyers seen before entry, at least. */
  minBuyers: number;
  /** Distinct non-creator buyers seen before entry, at most (0 = no cap). */
  maxBuyers: number;
  /** Creator's own buys in the first slots, at most, in SOL (0 = no cap). */
  maxDevBuySol: number;
  /** Real SOL reserve at decision time, at least (lamports). */
  minRealSol: bigint;
  /** Creator sold before entry: skip the coin. */
  skipDevSold: boolean;
  /** First buy (lamports); each buy is still capped at 1% of real SOL. */
  stakeLamports: bigint;
  /** One add-on buy once real SOL passes this (lamports), same size. */
  addRealSol: bigint;
  /** Smallest single buy worth paying the tx fee for (lamports). */
  minBuyLamports: bigint;
  /** Take profit: sell once the position is worth this over its cost (bps). */
  tpBps: number;
  /** Hard stop: sell once the position is worth this under its cost (bps). */
  slBps: number;
  /** Trailing stop arms once value reached cost * (1 + trailArmBps). */
  trailArmBps: number;
  /** Trailing stop: sell once value falls this far below its peak (bps). */
  trailBps: number;
  /** Exit after this many slots held. */
  maxHold: number;
  /** Slippage allowed on buys / sells (bps). */
  buySlippageBps: number;
  sellSlippageBps: number;
  /** Most SOL at cost across all positions at once. */
  maxExposureSol: number;
}

// The settings the bot trades with: coarse thresholds from the dev-window
// measurement above, deliberately NOT fine-tuned to a single best cell, so
// the edge is the structural pattern and not one window's noise.
export const DEFAULT_PARAMS: Params = {
  minAge: 0,
  maxAge: 3,
  minBuyers: 0,
  maxBuyers: 2,
  maxDevBuySol: 0.5,
  minRealSol: 300_000_000n,
  skipDevSold: true,
  stakeLamports: 100_000_000n,
  addRealSol: 0n,
  minBuyLamports: 5_000_000n,
  tpBps: 1_500,
  slBps: 2_000,
  trailArmBps: 1_000_000,
  trailBps: 1_000,
  maxHold: 50,
  buySlippageBps: 10_000,
  sellSlippageBps: 10_000,
  maxExposureSol: 2,
};

// The loud-launch rider for comparison: buy coins with >=4 distinct buyers
// and >=10 SOL of real reserves in their first slots, one add-on at 20 SOL,
// ride with a hard stop, a trailing stop and a take-profit. Best variant
// measured -1.06 SOL on the dev window; kept here so the two approaches can
// be backtested side by side with the same engine.
export const RIDER_PARAMS: Params = {
  minAge: 1,
  maxAge: 5,
  minBuyers: 4,
  maxBuyers: 0,
  maxDevBuySol: 0,
  minRealSol: 10_000_000_000n,
  skipDevSold: true,
  stakeLamports: 100_000_000n,
  addRealSol: 20_000_000_000n,
  minBuyLamports: 10_000_000n,
  tpBps: 15_000,
  slBps: 2_500,
  trailArmBps: 3_000,
  trailBps: 2_000,
  maxHold: 20_000,
  buySlippageBps: 1_500,
  sellSlippageBps: 10_000,
  maxExposureSol: 2,
};

// The loose quiet-coin approach (house sniper's entry shape) for comparison:
// small stakes on coins with few early buyers, quick exits. Measured -0.46
// SOL on the dev window with the sniper's own exits, -0.417 SOL with the
// shipped exits (tp 1500 / sl 2000 / maxHold 50).
export const BIRTH_PARAMS: Params = {
  minAge: 0,
  maxAge: 3,
  minBuyers: 0,
  maxBuyers: 3,
  maxDevBuySol: 2.5,
  minRealSol: 300_000_000n,
  skipDevSold: true,
  stakeLamports: 100_000_000n,
  addRealSol: 0n,
  minBuyLamports: 5_000_000n,
  tpBps: 1_500,
  slBps: 1_200,
  trailArmBps: 1_000_000,
  trailBps: 1_000,
  maxHold: 10,
  buySlippageBps: 10_000,
  sellSlippageBps: 10_000,
  maxExposureSol: 2,
};

const LAMPORTS = 1_000_000_000n;
const CURVE_FEE_BPS = 125n;
const BPS = 10_000n;

interface Tape {
  created: number | null;
  creator: Pubkey | null;
  buyers: Set<Pubkey>;
  devBuy: bigint;
  devSold: boolean;
  decided: boolean;
  added: boolean;
  lastExit: number;
}

interface Held {
  opened: number;
  peakValue: bigint;
  exiting: boolean;
  filled: boolean;
}

/** What selling `tokens` against (vq, vt) would pay after curve fees and one tx fee. */
function sellValue(tokens: bigint, vq: bigint, vt: bigint, tx: bigint): bigint {
  if (tokens <= 0n || vt <= 0n) return 0n;
  const q = (tokens * vq) / (vt + tokens);
  const fee = (q * CURVE_FEE_BPS + BPS - 1n) / BPS;
  return q - fee - tx;
}

export function createStrategy(p: Params = DEFAULT_PARAMS) {
  const tapes = new Map<Pubkey, Tape>();
  const held = new Map<Pubkey, Held>();
  /** Coins created within the last maxAge slots and not yet decided. */
  const watching = new Set<Pubkey>();

  const tapeOf = (mint: Pubkey): Tape => {
    let t = tapes.get(mint);
    if (t === undefined) {
      t = { created: null, creator: null, buyers: new Set(), devBuy: 0n, devSold: false, decided: false, added: false, lastExit: -1e12 };
      tapes.set(mint, t);
    }
    return t;
  };

  return {
    onBatch(state: BotState, batch: Batch): OrderInput[] {
      const now = batch.slot;
      const tx = state.txFeeLamports();
      const caps = state.hello.caps;
      const cap = caps.max_orders_per_batch;
      const orders: OrderInput[] = [];

      // Fold this batch's events into the tapes.
      const traded = new Set<Pubkey>();
      for (const e of batch.events) {
        if (e.event === 'CreateEvent') {
          const t = tapeOf(e.mint);
          t.created = e.slot;
          t.creator = e.creator;
          watching.add(e.mint);
        } else if (e.event === 'TradeEvent') {
          const t = tapeOf(e.mint);
          const age = t.created === null ? 1e9 : e.slot - t.created;
          if (age <= p.maxAge) {
            if (e.is_buy && e.user !== t.creator) t.buyers.add(e.user);
            if (e.user === t.creator) {
              if (e.is_buy) t.devBuy += BigInt(e.sol_amount);
              else t.devSold = true;
            }
          }
          traded.add(e.mint);
        } else {
          // CompleteEvent: the replay closes any position itself.
          const t = tapes.get(e.mint);
          if (t !== undefined) t.decided = true;
          watching.delete(e.mint);
        }
      }

      const marks = new Map(batch.marks.map((m) => [m.mint, m] as const));
      const pendingByMint = new Map<Pubkey, number>();
      for (const po of state.pending.values()) {
        pendingByMint.set(po.order.mint, (pendingByMint.get(po.order.mint) ?? 0) + 1);
      }

      // Exits first: stop loss, trailing stop, take profit, time limit.
      for (const [mint, h] of held) {
        const pos = state.positions.get(mint);
        const curve = state.curves.get(mint);
        if (pos === undefined) {
          if (!pendingByMint.has(mint)) {
            held.delete(mint);
            const t = tapeOf(mint);
            if (h.filled) t.lastExit = now;
          }
          continue;
        }
        h.filled = true;
        if (curve === undefined || curve.complete) continue;
        const mk = marks.get(mint);
        // Marks carry U64 decimal strings on the wire; curves carry bigint.
        const vq = mk ? BigInt(mk.virtual_quote_reserves) : curve.virtual_quote_reserves;
        const vt = mk ? BigInt(mk.virtual_token_reserves) : curve.virtual_token_reserves;
        const tokens = pos.token_amount;
        const cost = pos.cost_lamports;
        const value = sellValue(tokens, vq, vt, tx);
        if (value > h.peakValue) h.peakValue = value;
        let exit = h.exiting;
        if (!exit && value < (cost * (BPS - BigInt(p.slBps))) / BPS) exit = true;
        if (!exit && h.peakValue >= (cost * (BPS + BigInt(p.trailArmBps))) / BPS
          && value < (h.peakValue * (BPS - BigInt(p.trailBps))) / BPS) exit = true;
        if (!exit && p.tpBps < 100_000 && value >= (cost * (BPS + BigInt(p.tpBps))) / BPS) exit = true;
        if (!exit && now - h.opened > p.maxHold) exit = true;
        if (!exit) continue;
        h.exiting = true;
        let sellPending = false;
        for (const po of state.pending.values()) {
          if (po.order.mint === mint && po.order.side === 'sell') sellPending = true;
        }
        if (sellPending) continue;
        if (orders.length >= cap) break;
        orders.push({ side: 'sell', mint, token_amount: pos.token_amount, max_slippage_bps: p.sellSlippageBps });
      }

      // Entries and one add-on per coin.
      let free = state.freeCashLamports();
      let slotsLeft = caps.max_open_positions - state.committedPositionCount();
      let exposure = 0n;
      for (const [mint, h] of held) {
        const pos = state.positions.get(mint);
        exposure += pos !== undefined ? pos.cost_lamports : 0n;
      }
      const maxExposure = BigInt(Math.floor(p.maxExposureSol * 1e9));

      // Entries: evaluate every coin still inside its entry window, whether
      // or not it traded on this batch (a loud coin can go quiet for a slot
      // while its reserves still qualify it).
      for (const mint of [...watching]) {
        if (orders.length >= cap) break;
        const curve = state.curves.get(mint);
        const t = tapes.get(mint);
        if (t === undefined || t.created === null) {
          watching.delete(mint);
          continue;
        }
        const age = now - t.created;
        if (age > p.maxAge || t.decided) {
          watching.delete(mint);
          continue;
        }
        if (curve === undefined || curve.complete) continue;
        if (pendingByMint.has(mint)) continue;
        const rq = curve.real_quote_reserves;

        // First buy: a loud launch in its first slots.
        if (age < p.minAge) continue;
        if (t.buyers.size < p.minBuyers) continue;
        if (p.maxBuyers > 0 && t.buyers.size > p.maxBuyers) {
          t.decided = true;
          watching.delete(mint);
          continue;
        }
        if (p.maxDevBuySol > 0 && t.devBuy > BigInt(Math.floor(p.maxDevBuySol * 1e9))) {
          t.decided = true;
          watching.delete(mint);
          continue;
        }
        if (rq < p.minRealSol) continue;
        if (p.skipDevSold && t.devSold) continue;
        if (now - t.lastExit < 150) continue;
        if (slotsLeft <= 0) continue;
        const capSol = state.maxBuyLamports(mint);
        let amount = capSol < p.stakeLamports ? capSol : p.stakeLamports;
        if (amount > maxExposure - exposure) amount = maxExposure - exposure;
        if (amount > free - tx) amount = free - tx;
        if (amount < p.minBuyLamports) continue;
        orders.push({ side: 'buy', mint, quote_lamports: amount, max_slippage_bps: p.buySlippageBps });
        free -= amount + tx;
        exposure += amount;
        slotsLeft -= 1;
        t.decided = true;
        watching.delete(mint);
        held.set(mint, { opened: now, peakValue: 0n, exiting: false, filled: false });
      }

      // One add-on per coin while the curve keeps growing: double down only
      // on coins whose real reserves keep climbing after the first buy.
      if (p.addRealSol > 0n) {
        for (const [mint, h] of held) {
          if (orders.length >= cap) break;
          const t = tapes.get(mint);
          const curve = state.curves.get(mint);
          if (t === undefined || curve === undefined || curve.complete) continue;
          if (h.exiting || !h.filled || t.added) continue;
          if (pendingByMint.has(mint)) continue;
          if (curve.real_quote_reserves < p.addRealSol) continue;
          const pos = state.positions.get(mint);
          if (pos === undefined) continue;
          const capSol = state.maxBuyLamports(mint);
          let amount = capSol < p.stakeLamports ? capSol : p.stakeLamports;
          if (amount > maxExposure - exposure) amount = maxExposure - exposure;
          if (amount > free - tx) amount = free - tx;
          if (amount < p.minBuyLamports) continue;
          orders.push({ side: 'buy', mint, quote_lamports: amount, max_slippage_bps: p.buySlippageBps });
          free -= amount + tx;
          exposure += amount;
          t.added = true;
        }
      }
      return orders;
    },
  };
}

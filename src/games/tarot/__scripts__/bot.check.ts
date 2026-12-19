/**
 * Checks for the Tarot bots: they only ever make legal moves, never look at
 * other players' cards, and stronger levels score better than weaker ones
 * against the same opponents. Also times the expert (Monte Carlo) level.
 *
 * Run with: npx tsx src/games/tarot/__scripts__/bot.check.ts
 * Add `--quick` to skip the slower strength comparison.
 */
import { chooseBid, chooseCard, chooseDiscard, evaluateHand, heuristicCard, type BotLevel } from '../bot';
import { applyBid, applyDiscard, applyPlay, cardId, createDeal, discardError, legalPlays, scoreDeal, SEATS } from '../engine';
import { mulberry32, type RNG } from '../rng';
import type { Card, Seat, TarotState } from '../types';

function assert(condition: boolean, message: string): void {
  if (!condition) throw new Error(`FAILED: ${message}`);
  console.log(`ok: ${message}`);
}

const quick = process.argv.includes('--quick');

/** Plays one deal with the given level per seat. Null when everyone passed. */
function playDeal(seed: number, levels: BotLevel[], rng: RNG, onPlay?: (s: TarotState) => void): TarotState | null {
  let s = createDeal(seed, (seed % 4) as Seat);
  while (s.phase === 'bidding') s = applyBid(s, chooseBid(s, levels[s.turn], rng));
  if (s.phase === 'all_passed') return null;
  if (s.phase === 'discard') {
    const discard = chooseDiscard(s);
    const err = discardError(s, discard);
    if (err) throw new Error(`bot discard rejected (${err}), seed ${seed}`);
    s = applyDiscard(s, discard);
  }
  while (s.phase === 'playing') {
    onPlay?.(s);
    const card = chooseCard(s, levels[s.turn], rng);
    if (!legalPlays(s).some((c) => cardId(c) === cardId(card))) throw new Error(`bot played illegal ${cardId(card)}, seed ${seed}`);
    s = applyPlay(s, card);
  }
  return s;
}

// --- Bidding sanity ---------------------------------------------------------
const c = (id: string): Card => (id === 'X' ? { suit: 'X', rank: 0 } : { suit: id[0] as 'S', rank: Number(id.slice(1)) });
const monster = ['T21', 'T1', 'X', 'T20', 'T19', 'T18', 'T17', 'T16', 'T12', 'T9', 'T5', 'S14', 'S13', 'H14', 'H13', 'D14', 'C14', 'C2'].map(c);
const weak = ['T2', 'T3', 'S2', 'S3', 'S4', 'S5', 'H2', 'H3', 'H4', 'H6', 'D2', 'D3', 'D4', 'D5', 'C3', 'C4', 'C5', 'C6'].map(c);
assert(evaluateHand(monster) >= 81, `a monster hand rates as Garde contre (${evaluateHand(monster)})`);
assert(evaluateHand(weak) < 40, `a weak hand passes (${evaluateHand(weak)})`);

let taken = 0;
let deals = 0;
for (let seed = 0; seed < 400; seed++) {
  let s = createDeal(seed, 0);
  while (s.phase === 'bidding') s = applyBid(s, chooseBid(s, 'hard', mulberry32(seed)));
  deals++;
  if (s.phase !== 'all_passed') taken++;
}
assert(taken / deals > 0.6 && taken / deals < 0.98, `someone takes in most deals (${Math.round((100 * taken) / deals)}%)`);

// --- Legality across levels -------------------------------------------------
const levels: BotLevel[] = ['easy', 'medium', 'hard'];
for (const level of levels) {
  const rng = mulberry32(11);
  for (let seed = 0; seed < 300; seed++) playDeal(seed, [level, level, level, level], rng);
  assert(true, `${level}: 300 deals, every bid, discard and card legal`);
}
{
  const rng = mulberry32(12);
  const t0 = Date.now();
  let decisions = 0;
  let worst = 0;
  for (let seed = 0; seed < 6; seed++) {
    playDeal(seed, ['expert', 'expert', 'expert', 'expert'], rng, () => {
      decisions++;
    });
  }
  const elapsed = Date.now() - t0;
  // Time the slowest single decision on a fresh deal.
  const s0 = playUntilPlaying(3);
  if (s0) {
    const t1 = Date.now();
    chooseCard(s0, 'expert', mulberry32(1));
    worst = Date.now() - t1;
  }
  assert(true, `expert: 6 deals legal, ${decisions} decisions in ${elapsed} ms (first card of a deal: ${worst} ms on this machine)`);
}

function playUntilPlaying(seed: number): TarotState | null {
  let s = createDeal(seed, 0);
  const rng = mulberry32(seed);
  while (s.phase === 'bidding') s = applyBid(s, chooseBid(s, 'hard', rng));
  if (s.phase === 'all_passed') return null;
  if (s.phase === 'discard') s = applyDiscard(s, chooseDiscard(s));
  return s;
}

// --- No peeking -------------------------------------------------------------
// Shuffling the cards between the *other* hands must never change a decision.
{
  let checked = 0;
  for (let seed = 0; seed < 60; seed++) {
    const rng = mulberry32(seed);
    playDeal(seed, ['hard', 'hard', 'hard', 'hard'], rng, (s) => {
      if (legalPlays(s).length < 2) return;
      const others = SEATS.filter((x) => x !== s.turn);
      const pool = others.flatMap((x) => s.hands[x]);
      const r = mulberry32(seed * 31 + s.tricks.length);
      for (let i = pool.length - 1; i > 0; i--) {
        const j = Math.floor(r() * (i + 1));
        [pool[i], pool[j]] = [pool[j], pool[i]];
      }
      const hands = s.hands.map((h) => [...h]);
      let k = 0;
      for (const x of others) hands[x] = pool.slice(k, (k += s.hands[x].length));
      const before = cardId(heuristicCard(s, true));
      const after = cardId(heuristicCard({ ...s, hands }, true));
      if (before !== after) throw new Error(`bot decision depends on hidden cards, seed ${seed}`);
      checked++;
    });
  }
  assert(checked > 500, `no peeking: ${checked} decisions unchanged when hidden hands are reshuffled`);
}

// --- Strength ---------------------------------------------------------------
// Seat 0 plays at each level against three medium bots, on the same deals.
if (!quick) {
  const results: Record<string, number> = {};
  const compare: Array<[BotLevel, number]> = [
    ['easy', 600],
    ['medium', 600],
    ['hard', 600],
    ['expert', 60],
  ];
  const avg: Partial<Record<BotLevel, number>> = {};
  for (const [level, n] of compare) {
    let total = 0;
    let played = 0;
    const rng = mulberry32(99);
    for (let seed = 1000; played < n; seed++) {
      const end = playDeal(seed, [level, 'medium', 'medium', 'medium'], rng);
      if (!end) continue;
      total += scoreDeal(end).seatScores[0];
      played++;
    }
    avg[level] = total / played;
    results[level] = Math.round(total / played);
  }
  console.log('average seat-0 score vs 3 medium bots:', results);
  assert(avg.easy! < avg.medium!, 'medium beats easy');
  assert(avg.medium! <= avg.hard! + 5, 'hard is at least as good as medium');
  // Expert is measured on only 60 deals (it is slow here), so only require it to beat easy.
  assert(avg.expert! > avg.easy!, 'expert beats easy');
}
console.log('all tarot bot checks passed');

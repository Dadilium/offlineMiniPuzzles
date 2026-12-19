/**
 * Assertion checks for the Tarot rules engine: targeted cases for the play,
 * discard and scoring rules, then a fuzz over many seeded deals played out
 * with random legal moves, checking that cards and points are conserved.
 *
 * Run with: npx tsx src/games/tarot/__scripts__/engine.check.ts
 */
import {
  applyBid,
  applyDiscard,
  applyPlay,
  cardId,
  cardPoints,
  createDeal,
  discardError,
  fullDeck,
  isForbiddenDiscard,
  isTrump,
  legalBids,
  legalCards,
  legalPlays,
  maxTrumpsInDiscard,
  scoreDeal,
  takerCampTally,
  TOTAL_POINTS,
  trickWinner,
} from '../engine';
import { mulberry32 } from '../rng';
import type { Card, Play, Seat, TarotState } from '../types';

function assert(condition: boolean, message: string): void {
  if (!condition) throw new Error(`FAILED: ${message}`);
  console.log(`ok: ${message}`);
}

const c = (id: string): Card => {
  if (id === 'X') return { suit: 'X', rank: 0 };
  return { suit: id[0] as 'S', rank: Number(id.slice(1)) };
};
const ids = (cards: Card[]) => cards.map(cardId).sort().join(',');
const plays = (...list: Array<[Seat, string]>): Play[] => list.map(([seat, id]) => ({ seat, card: c(id) }));

// --- Deck -------------------------------------------------------------------
const deck = fullDeck();
assert(deck.length === 78, 'deck has 78 cards');
assert(deck.reduce((sum, card) => sum + cardPoints(card), 0) === TOTAL_POINTS, 'deck is worth 91 points');

// --- Play rules -------------------------------------------------------------
const hand = ['H3', 'H12', 'T5', 'T15', 'X', 'S1'].map(c);
assert(ids(legalCards(hand, [])) === ids(hand), 'leading: any card');
assert(ids(legalCards(hand, plays([1, 'H7']))) === ids(['H3', 'H12', 'X'].map(c)), 'must follow suit (Excuse always allowed)');
assert(ids(legalCards(hand, plays([1, 'D7']))) === ids(['T5', 'T15', 'X'].map(c)), 'void in suit: must trump');
assert(ids(legalCards(hand, plays([1, 'D7'], [2, 'T10']))) === ids(['T15', 'X'].map(c)), 'must overtrump when possible');
assert(ids(legalCards(hand, plays([1, 'T18']))) === ids(['T5', 'T15', 'X'].map(c)), 'cannot overtrump: any trump');
assert(ids(legalCards(hand, plays([1, 'X']))) === ids(hand), 'Excuse led: next card is free');
assert(ids(legalCards(hand, plays([1, 'X'], [2, 'H1']))) === ids(['H3', 'H12', 'X'].map(c)), 'Excuse led: second card sets the suit');
const noTrumps = ['H3', 'S1'].map(c);
assert(ids(legalCards(noTrumps, plays([1, 'D7']))) === ids(noTrumps), 'no suit, no trump: any card');

assert(trickWinner(plays([0, 'H7'], [1, 'H14'], [2, 'S14'], [3, 'H2'])) === 1, 'highest of led suit wins');
assert(trickWinner(plays([0, 'H7'], [1, 'H14'], [2, 'T1'], [3, 'H2'])) === 2, 'any trump beats the suit');
assert(trickWinner(plays([0, 'X'], [1, 'D3'], [2, 'D10'], [3, 'S14'])) === 2, 'Excuse never wins; card after it sets the suit');

// --- Bidding ----------------------------------------------------------------
let s: TarotState = createDeal(42, 3);
assert(s.turn === 0, 'first bid is right of the dealer');
s = applyBid(s, 'garde');
assert(!legalBids(s).includes('petite') && legalBids(s).includes('garde_sans'), 'must outbid the current contract');
s = applyBid(applyBid(applyBid(s, 'pass'), 'pass'), 'pass');
assert(s.phase === 'discard' && s.taker === 0 && s.hands[0].length === 24, 'garde: taker takes the chien');

const allPass = ['pass', 'pass', 'pass', 'pass'].reduce<TarotState>((st, b) => applyBid(st, b as 'pass'), createDeal(7, 0));
assert(allPass.phase === 'all_passed', 'everyone passing voids the deal');

let sans = createDeal(9, 0);
sans = applyBid(applyBid(applyBid(applyBid(sans, 'garde_sans'), 'pass'), 'pass'), 'pass');
assert(sans.phase === 'playing' && sans.discard.length === 6 && sans.hands[1].length === 18, 'garde sans: chien set aside unseen');

// --- Discard ----------------------------------------------------------------
const takerHand = s.hands[0];
const okDiscard = takerHand.filter((x) => !isTrump(x) && !isForbiddenDiscard(x)).slice(0, 6);
if (okDiscard.length === 6) {
  assert(discardError(s, okDiscard) === null, 'plain cards are a valid discard');
  const forbidden = takerHand.find(isForbiddenDiscard);
  if (forbidden) assert(discardError(s, [...okDiscard.slice(0, 5), forbidden]) !== null, `a king or oudler (${cardId(forbidden)}) cannot be discarded`);
  assert(discardError(s, okDiscard.slice(0, 5)) !== null, 'discard must be exactly 6 cards');
  const discarded = applyDiscard(s, okDiscard);
  assert(discarded.phase === 'playing' && discarded.hands[0].length === 18, 'after the discard the taker holds 18 cards');
  const withTrump = [...okDiscard.slice(0, 5), takerHand.find((x) => isTrump(x) && !isForbiddenDiscard(x))!];
  if (maxTrumpsInDiscard(takerHand) === 0) assert(discardError(s, withTrump) !== null, 'trump discard refused while plain cards remain');
}

// --- Scoring: hand-built finished deal --------------------------------------
// Taker (seat 0, garde) wins every trick except one where seat 1 plays the Excuse.
{
  const base = createDeal(1, 3);
  const all = fullDeck();
  const excuse = all.find((x) => x.suit === 'X')!;
  const others = all.filter((x) => x.suit !== 'X');
  const discard = others.slice(0, 6);
  const rest = others.slice(6); // 71 cards
  const tricks = [];
  // Trick 1: seat 1 plays the Excuse, seat 0 wins it.
  tricks.push({ plays: [{ seat: 0 as Seat, card: rest[0] }, { seat: 1 as Seat, card: excuse }, { seat: 2 as Seat, card: rest[1] }, { seat: 3 as Seat, card: rest[2] }], winner: 0 as Seat });
  for (let i = 3; i + 3 < rest.length + 1; i += 4) {
    tricks.push({ plays: [0, 1, 2, 3].map((k) => ({ seat: k as Seat, card: rest[i + k] })), winner: 0 as Seat });
  }
  const done: TarotState = { ...base, phase: 'done', taker: 0, contract: 'garde', discard, tricks, hands: [[], [], [], []], currentTrick: [] };
  const tally = takerCampTally(done);
  assert(tally.points === TOTAL_POINTS - 4, 'Excuse exchange: owner keeps 4.5, gives 0.5 to the winner');
  assert(tally.oudlers === 2, 'taker counts the Petit and 21, not the defender\'s Excuse');
  const score = scoreDeal(done);
  assert(score.takerWon && score.pointsNeeded === 41, 'two oudlers need 41 points');
  assert(score.takerScore === (25 + 46) * 2, 'garde score = (25 + 46) x 2');
  assert(score.seatScores.reduce((a, b) => a + b, 0) === 0, 'seat scores sum to zero');
}

// --- Fuzz -------------------------------------------------------------------
const rng = mulberry32(2026);
const pick = <T,>(xs: T[]): T => xs[Math.floor(rng() * xs.length)];
let played = 0;
let takerWins = 0;
for (let seed = 0; seed < 2000; seed++) {
  let st = createDeal(seed, (seed % 4) as Seat);
  const again = createDeal(seed, (seed % 4) as Seat);
  if (ids(st.hands[0]) !== ids(again.hands[0])) throw new Error('deal is not deterministic');
  while (st.phase === 'bidding') {
    const bids = legalBids(st);
    st = applyBid(st, rng() < 0.6 ? 'pass' : pick(bids));
  }
  if (st.phase === 'all_passed') continue;
  if (st.phase === 'discard') {
    const h = st.hands[st.taker!];
    const plain = h.filter((x) => !isTrump(x) && !isForbiddenDiscard(x));
    const trumps = h.filter((x) => isTrump(x) && !isForbiddenDiscard(x));
    st = applyDiscard(st, [...plain, ...trumps].slice(0, 6));
  }
  while (st.phase === 'playing') {
    const legal = legalPlays(st);
    if (legal.length === 0) throw new Error(`no legal play, seed ${seed}`);
    st = applyPlay(st, pick(legal));
  }
  const seen = [...st.discard, ...st.tricks.flatMap((t) => t.plays.map((p) => p.card))];
  if (seen.length !== 78 || new Set(seen.map(cardId)).size !== 78) throw new Error(`cards not conserved, seed ${seed}`);
  const score = scoreDeal(st);
  if (score.takerPoints < 0 || score.takerPoints > TOTAL_POINTS) throw new Error(`points out of range, seed ${seed}`);
  if (score.seatScores.reduce((a, b) => a + b, 0) !== 0) throw new Error(`scores don't sum to 0, seed ${seed}`);
  played++;
  if (score.takerWon) takerWins++;
}
assert(played > 500, `fuzz: ${played} random deals played out with cards and points conserved (taker won ${takerWins})`);
console.log('all tarot engine checks passed');

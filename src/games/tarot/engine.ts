import { mulberry32, type RNG } from './rng';
import type { Bid, Card, CompletedTrick, Contract, DealScore, Play, Seat, Suit, TarotState } from './types';

// Pure rules for French Tarot with 4 players (FFT rules), one deal at a
// time. Bonuses (poignée, petit au bout, chelem) are intentionally left out:
// scoring only decides whether the taker made their contract and by how much.
// Every function returns a new state and never mutates its input.

export const SEATS: readonly Seat[] = [0, 1, 2, 3];
export const PLAIN_SUITS: readonly Suit[] = ['S', 'H', 'D', 'C'];
export const HAND_SIZE = 18;
export const CHIEN_SIZE = 6;
export const TOTAL_POINTS = 91;

/** Contracts from weakest to strongest; index + 1 is the bid's rank. */
export const CONTRACTS: readonly Contract[] = ['petite', 'garde', 'garde_sans', 'garde_contre'];

export const CONTRACT_MULTIPLIER: Readonly<Record<Contract, number>> = {
  petite: 1,
  garde: 2,
  garde_sans: 4,
  garde_contre: 6,
};

/** Card points the taker needs, by number of oudlers (0-3) in their camp. */
export const POINTS_NEEDED: readonly number[] = [56, 51, 41, 36];

const CONTRACT_BASE = 25;

// ---------------------------------------------------------------------------
// Cards

export function cardId(card: Card): string {
  return `${card.suit}${card.rank}`;
}

export function sameCard(a: Card, b: Card): boolean {
  return a.suit === b.suit && a.rank === b.rank;
}

export function isTrump(card: Card): boolean {
  return card.suit === 'T';
}

export function isExcuse(card: Card): boolean {
  return card.suit === 'X';
}

/** Le Petit (trump 1), the 21 and the Excuse. */
export function isOudler(card: Card): boolean {
  return isExcuse(card) || (card.suit === 'T' && (card.rank === 1 || card.rank === 21));
}

export function isKing(card: Card): boolean {
  return card.suit !== 'T' && card.suit !== 'X' && card.rank === 14;
}

/** Card value in points (x.5 values are exact in floating point, so sums stay exact). */
export function cardPoints(card: Card): number {
  if (isOudler(card)) return 4.5;
  if (card.suit === 'T') return 0.5;
  switch (card.rank) {
    case 14:
      return 4.5;
    case 13:
      return 3.5;
    case 12:
      return 2.5;
    case 11:
      return 1.5;
    default:
      return 0.5;
  }
}

export function fullDeck(): Card[] {
  const deck: Card[] = [];
  for (const suit of PLAIN_SUITS) {
    for (let rank = 1; rank <= 14; rank++) deck.push({ suit, rank });
  }
  for (let rank = 1; rank <= 21; rank++) deck.push({ suit: 'T', rank });
  deck.push({ suit: 'X', rank: 0 });
  return deck;
}

const SUIT_ORDER: Record<Card['suit'], number> = { T: 0, X: 1, S: 2, H: 3, C: 4, D: 5 };

/** Display order for a hand: trumps (high first), Excuse, then suits alternating colors, high first. */
export function sortHand(hand: readonly Card[]): Card[] {
  return [...hand].sort((a, b) => SUIT_ORDER[a.suit] - SUIT_ORDER[b.suit] || b.rank - a.rank);
}

function shuffle<T>(items: T[], rng: RNG): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** "Petit sec": the Petit is the hand's only trump and there's no Excuse -- the deal must be redone. */
export function isPetitSec(hand: readonly Card[]): boolean {
  const trumps = hand.filter(isTrump);
  return trumps.length === 1 && trumps[0].rank === 1 && !hand.some(isExcuse);
}

// ---------------------------------------------------------------------------
// Dealing

/**
 * Deterministic deal for a seed. Re-shuffles (from the same RNG stream)
 * until no hand is a Petit sec, so a seed always yields one playable deal.
 * Shuffling the full deck then slicing is equivalent in distribution to the
 * real deal-by-threes, so we don't simulate packets.
 */
export function createDeal(seed: number, dealer: Seat): TarotState {
  const rng = mulberry32(seed);
  for (;;) {
    const deck = shuffle(fullDeck(), rng);
    const hands = SEATS.map((s) => sortHand(deck.slice(s * HAND_SIZE, (s + 1) * HAND_SIZE)));
    if (hands.some(isPetitSec)) continue;
    return {
      dealer,
      hands,
      chien: deck.slice(4 * HAND_SIZE),
      bids: [null, null, null, null],
      phase: 'bidding',
      turn: nextSeat(dealer),
      taker: null,
      contract: null,
      discard: [],
      currentTrick: [],
      tricks: [],
    };
  }
}

export function nextSeat(seat: Seat): Seat {
  return ((seat + 1) % 4) as Seat;
}

// ---------------------------------------------------------------------------
// Bidding

function contractRank(bid: Bid | null): number {
  return bid === null || bid === 'pass' ? 0 : CONTRACTS.indexOf(bid) + 1;
}

export function highestBid(state: TarotState): { seat: Seat; contract: Contract } | null {
  let best: { seat: Seat; contract: Contract } | null = null;
  for (const seat of SEATS) {
    const bid = state.bids[seat];
    if (bid && bid !== 'pass' && contractRank(bid) > contractRank(best?.contract ?? null)) best = { seat, contract: bid };
  }
  return best;
}

/** Pass, or any contract stronger than the current highest bid. */
export function legalBids(state: TarotState): Bid[] {
  if (state.phase !== 'bidding') return [];
  const floor = contractRank(highestBid(state)?.contract ?? null);
  return ['pass', ...CONTRACTS.filter((c) => contractRank(c) > floor)];
}

export function applyBid(state: TarotState, bid: Bid): TarotState {
  if (!legalBids(state).includes(bid)) throw new Error(`illegal bid ${bid} for seat ${state.turn}`);
  const bids = [...state.bids];
  bids[state.turn] = bid;
  const next: TarotState = { ...state, bids, turn: nextSeat(state.turn) };
  if (bids.some((b) => b === null)) return next;

  const best = highestBid(next);
  if (!best) return { ...next, phase: 'all_passed' };
  const leader = nextSeat(state.dealer);
  const withTaker: TarotState = { ...next, taker: best.seat, contract: best.contract };

  if (best.contract === 'petite' || best.contract === 'garde') {
    // The taker shows the chien, adds it to their hand, then discards 6.
    const hands = [...withTaker.hands];
    hands[best.seat] = sortHand([...hands[best.seat], ...state.chien]);
    return { ...withTaker, hands, phase: 'discard', turn: best.seat };
  }
  // Garde sans / contre: the chien stays face down and goes to a camp at scoring.
  return { ...withTaker, discard: [...state.chien], phase: 'playing', turn: leader };
}

// ---------------------------------------------------------------------------
// Discard (écart)

/** Cards that may never be discarded: kings and oudlers. */
export function isForbiddenDiscard(card: Card): boolean {
  return isKing(card) || isOudler(card);
}

/** How many trumps the taker is allowed to discard -- only as many as needed to make up 6. */
export function maxTrumpsInDiscard(hand: readonly Card[]): number {
  const plain = hand.filter((c) => !isTrump(c) && !isForbiddenDiscard(c)).length;
  return Math.max(0, CHIEN_SIZE - plain);
}

export function discardError(state: TarotState, cards: readonly Card[]): string | null {
  if (state.phase !== 'discard' || state.taker === null) return 'not in discard phase';
  if (cards.length !== CHIEN_SIZE) return `discard must be exactly ${CHIEN_SIZE} cards`;
  const hand = state.hands[state.taker];
  const ids = new Set(cards.map(cardId));
  if (ids.size !== cards.length) return 'duplicate card in discard';
  if (!cards.every((c) => hand.some((h) => sameCard(h, c)))) return 'card not in hand';
  if (cards.some(isForbiddenDiscard)) return 'kings and oudlers cannot be discarded';
  if (cards.filter(isTrump).length > maxTrumpsInDiscard(hand)) return 'trumps can only be discarded when nothing else is left';
  return null;
}

export function applyDiscard(state: TarotState, cards: readonly Card[]): TarotState {
  const err = discardError(state, cards);
  if (err) throw new Error(err);
  const taker = state.taker as Seat;
  const hands = [...state.hands];
  hands[taker] = hands[taker].filter((h) => !cards.some((c) => sameCard(h, c)));
  return { ...state, hands, discard: [...cards], phase: 'playing', turn: nextSeat(state.dealer) };
}

// ---------------------------------------------------------------------------
// Card play

/** Suit the trick must follow: set by the first card that isn't the Excuse. Null if none yet. */
export function ledSuit(trick: readonly Play[]): Card['suit'] | null {
  const first = trick.find((p) => !isExcuse(p.card));
  return first ? first.card.suit : null;
}

/**
 * Legal cards for `hand` on `trick`: the Excuse can always be played;
 * otherwise follow the led suit; failing that (or when trumps are led) play
 * a trump, beating the highest trump already in the trick if possible; with
 * no trump either, play anything.
 */
export function legalCards(hand: readonly Card[], trick: readonly Play[]): Card[] {
  const led = ledSuit(trick);
  if (led === null) return [...hand];
  const excuse = hand.filter(isExcuse);
  if (led !== 'T') {
    const follow = hand.filter((c) => c.suit === led);
    if (follow.length > 0) return [...follow, ...excuse];
  }
  const trumps = hand.filter(isTrump);
  if (trumps.length === 0) return [...hand];
  const topTrump = Math.max(0, ...trick.filter((p) => isTrump(p.card)).map((p) => p.card.rank));
  const over = trumps.filter((c) => c.rank > topTrump);
  return [...(over.length > 0 ? over : trumps), ...excuse];
}

export function legalPlays(state: TarotState): Card[] {
  if (state.phase !== 'playing') return [];
  return legalCards(state.hands[state.turn], state.currentTrick);
}

/** Highest trump wins; with no trump, the highest card of the led suit. The Excuse never wins. */
export function trickWinner(trick: readonly Play[]): Seat {
  const led = ledSuit(trick);
  let best: Play | null = null;
  for (const play of trick) {
    if (isExcuse(play.card)) continue;
    if (!best) {
      best = play;
      continue;
    }
    const bTrump = isTrump(best.card);
    const pTrump = isTrump(play.card);
    if (pTrump && !bTrump) best = play;
    else if (pTrump === bTrump && play.card.suit === best.card.suit && play.card.rank > best.card.rank) best = play;
    else if (!pTrump && !bTrump && play.card.suit === led && best.card.suit !== led) best = play;
  }
  // A trick of only the Excuse can't happen with 4 players; fall back to the leader.
  return (best ?? trick[0]).seat;
}

export function applyPlay(state: TarotState, card: Card): TarotState {
  if (!legalPlays(state).some((c) => sameCard(c, card))) throw new Error(`illegal card ${cardId(card)} for seat ${state.turn}`);
  const hands = [...state.hands];
  hands[state.turn] = hands[state.turn].filter((c) => !sameCard(c, card));
  const currentTrick = [...state.currentTrick, { seat: state.turn, card }];
  if (currentTrick.length < 4) return { ...state, hands, currentTrick, turn: nextSeat(state.turn) };

  const winner = trickWinner(currentTrick);
  const tricks = [...state.tricks, { plays: currentTrick, winner }];
  const done = tricks.length === HAND_SIZE;
  return { ...state, hands, currentTrick: [], tricks, turn: winner, phase: done ? 'done' : 'playing' };
}

// ---------------------------------------------------------------------------
// Scoring

/**
 * Card points and oudlers for the taker's camp. The Excuse stays with its
 * owner's camp, which gives the trick winner a half-point card in exchange
 * -- except on the last trick, where the Excuse goes to whoever won it.
 */
export function takerCampTally(state: TarotState): { points: number; oudlers: number } {
  if (state.taker === null || state.contract === null) throw new Error('no taker');
  const taker = state.taker;
  let points = 0;
  let oudlers = 0;
  const add = (card: Card, toTaker: boolean) => {
    if (!toTaker) return;
    points += cardPoints(card);
    if (isOudler(card)) oudlers++;
  };

  const discardToTaker = state.contract !== 'garde_contre';
  for (const card of state.discard) add(card, discardToTaker);

  state.tricks.forEach((trick: CompletedTrick, index) => {
    const winnerIsTaker = trick.winner === taker;
    const lastTrick = index === state.tricks.length - 1;
    for (const play of trick.plays) {
      if (isExcuse(play.card) && !lastTrick) {
        const ownerIsTaker = play.seat === taker;
        add(play.card, ownerIsTaker);
        if (ownerIsTaker !== winnerIsTaker) points += winnerIsTaker ? 0.5 : -0.5;
        continue;
      }
      add(play.card, winnerIsTaker);
    }
  });
  return { points, oudlers };
}

/** Result of a finished deal: contract score = (25 + margin) x multiplier, taker scores it 3 times. */
export function scoreDeal(state: TarotState): DealScore {
  if (state.phase !== 'done') throw new Error('deal is not finished');
  const taker = state.taker as Seat;
  const contract = state.contract as Contract;
  const { points, oudlers } = takerCampTally(state);
  const pointsNeeded = POINTS_NEEDED[oudlers];
  const diff = points - pointsNeeded;
  const takerWon = diff >= 0;
  // Half points are rounded up in the margin (e.g. made by 2.5 -> 3).
  const magnitude = (CONTRACT_BASE + Math.ceil(Math.abs(diff))) * CONTRACT_MULTIPLIER[contract];
  const takerScore = takerWon ? magnitude : -magnitude;
  const seatScores = SEATS.map((s) => (s === taker ? 3 * takerScore : -takerScore)) as DealScore['seatScores'];
  return { taker, contract, oudlers, takerPoints: points, pointsNeeded, takerWon, takerScore, seatScores };
}

/** Did seat 0 (the human player) end up in the winning camp? */
export function humanWon(score: DealScore): boolean {
  return score.takerWon === (score.taker === 0);
}

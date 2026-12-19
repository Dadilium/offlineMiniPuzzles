import type { DifficultyTier } from '../../state/difficultyTiers';
import {
  CHIEN_SIZE,
  CONTRACTS,
  PLAIN_SUITS,
  SEATS,
  applyPlay,
  cardId,
  cardPoints,
  fullDeck,
  isExcuse,
  isForbiddenDiscard,
  isKing,
  isTrump,
  ledSuit,
  legalBids,
  legalPlays,
  maxTrumpsInDiscard,
  scoreDeal,
  trickWinner,
} from './engine';
import type { RNG } from './rng';
import type { Bid, Card, Contract, Play, Seat, Suit, TarotState } from './types';

// Computer opponents. Every decision only reads public information (cards
// played so far, the bids, the chien when it was shown) plus the bot's own
// hand -- never another seat's cards. Strength follows the hub's difficulty
// tier:
//   easy    -- sound bidding, but often plays a random legal card
//   medium  -- full card-play heuristics
//   hard    -- heuristics + tracks which players are out of a suit or of trumps
//   expert  -- hard, plus a Monte Carlo search over guessed hands for every card

export type BotLevel = Extract<DifficultyTier, 'easy' | 'medium' | 'hard' | 'expert'>;

export function botLevelForTier(tier: DifficultyTier): BotLevel {
  return tier === 'infernal' ? 'expert' : tier;
}

// ---------------------------------------------------------------------------
// Bidding

/**
 * Classic point-count hand evaluation: oudlers, trump length and strength,
 * honours, long suits and short suits. Roughly: < 40 pass, 40+ Petite,
 * 56+ Garde, 71+ Garde sans, 81+ Garde contre.
 */
export function evaluateHand(hand: readonly Card[]): number {
  const trumps = hand.filter(isTrump);
  let score = 0;
  if (trumps.some((c) => c.rank === 21)) score += 10;
  if (hand.some(isExcuse)) score += 8;
  if (trumps.some((c) => c.rank === 1)) score += trumps.length >= 6 ? 8 : trumps.length >= 4 ? 5 : 1;
  for (const t of trumps) score += t.rank >= 16 ? 3 : 2;
  if (trumps.length >= 6) score += (trumps.length - 5) * 2;

  for (const suit of PLAIN_SUITS) {
    const cards = hand.filter((c) => c.suit === suit);
    const has = (rank: number) => cards.some((c) => c.rank === rank);
    if (has(14) && has(13)) score += 10;
    else if (has(14)) score += 6;
    else if (has(13)) score += cards.length >= 3 ? 3 : 1;
    if (has(12)) score += cards.length >= 3 ? 2 : 1;
    if (has(11)) score += 1;
    if (cards.length >= 5) score += (cards.length - 4) * 3;
    if (cards.length === 0) score += 6;
    else if (cards.length === 1) score += 3;
  }
  return score;
}

const BID_THRESHOLDS: ReadonlyArray<[number, Contract]> = [
  [81, 'garde_contre'],
  [71, 'garde_sans'],
  [56, 'garde'],
  [40, 'petite'],
];

export function chooseBid(state: TarotState, level: BotLevel, rng: RNG): Bid {
  const legal = legalBids(state);
  // Easy bots misjudge their hand a little, in both directions.
  const noise = level === 'easy' ? (rng() - 0.5) * 16 : level === 'medium' ? (rng() - 0.5) * 6 : 0;
  const value = evaluateHand(state.hands[state.turn]) + noise;
  const wanted = BID_THRESHOLDS.find(([min]) => value >= min)?.[1];
  if (!wanted) return 'pass';
  // Someone already bid as high or higher: let them have it.
  return legal.includes(wanted) ? wanted : 'pass';
}

// ---------------------------------------------------------------------------
// Discard

/**
 * Picks 6 cards to put aside: empty the shortest suits first (so the taker
 * can trump them), banking their highest cards; suits holding a king go last
 * since the king can't leave. Trumps only when forced, lowest first.
 */
export function chooseDiscard(state: TarotState): Card[] {
  const hand = state.hands[state.taker as Seat];
  const plain = hand.filter((c) => !isTrump(c) && !isForbiddenDiscard(c));
  const suitOrder = [...PLAIN_SUITS].sort((a, b) => {
    const len = (s: Suit) => hand.filter((c) => c.suit === s).length;
    const king = (s: Suit) => (hand.some((c) => c.suit === s && isKing(c)) ? 1 : 0);
    return king(a) - king(b) || len(a) - len(b);
  });
  const picked: Card[] = [];
  for (const suit of suitOrder) {
    const cards = plain.filter((c) => c.suit === suit).sort((a, b) => b.rank - a.rank);
    for (const c of cards) if (picked.length < CHIEN_SIZE) picked.push(c);
  }
  if (picked.length < CHIEN_SIZE) {
    const trumps = hand.filter((c) => isTrump(c) && !isForbiddenDiscard(c)).sort((a, b) => a.rank - b.rank);
    picked.push(...trumps.slice(0, Math.min(maxTrumpsInDiscard(hand), CHIEN_SIZE - picked.length)));
  }
  return picked;
}

// ---------------------------------------------------------------------------
// Public knowledge

interface Shortness {
  /** Plain suits this seat has failed to follow. */
  voids: Set<Suit>;
  /** Failed to trump when it had to: holds no trump at all. */
  noTrump: boolean;
}

/** What every player can deduce from the cards played so far. */
export function deduceShortness(state: TarotState): Shortness[] {
  const out: Shortness[] = SEATS.map(() => ({ voids: new Set<Suit>(), noTrump: false }));
  const tricks: Play[][] = [...state.tricks.map((t) => t.plays), state.currentTrick];
  for (const plays of tricks) {
    plays.forEach((play, i) => {
      if (isExcuse(play.card)) return;
      const led = ledSuit(plays.slice(0, i));
      if (led === null) return;
      const s = out[play.seat];
      if (led !== 'T' && play.card.suit !== led) {
        s.voids.add(led as Suit);
        if (!isTrump(play.card)) s.noTrump = true;
      } else if (led === 'T' && !isTrump(play.card)) {
        s.noTrump = true;
      }
    });
  }
  return out;
}

function playedCards(state: TarotState): Card[] {
  return [...state.tricks.flatMap((t) => t.plays.map((p) => p.card)), ...state.currentTrick.map((p) => p.card)];
}

function sameCamp(state: TarotState, a: Seat, b: Seat): boolean {
  return a === b || (a !== state.taker && b !== state.taker);
}

// ---------------------------------------------------------------------------
// Card play: heuristics

interface Ctx {
  state: TarotState;
  seat: Seat;
  hand: Card[];
  /** Cards neither in this hand nor played: could still show up. */
  outstanding: Card[];
  shortness: Shortness[] | null;
}

function makeCtx(state: TarotState, trackVoids: boolean): Ctx {
  const seat = state.turn;
  const hand = state.hands[seat];
  const gone = [...playedCards(state), ...hand];
  // The taker knows their own discard is out of play.
  if (seat === state.taker && (state.contract === 'petite' || state.contract === 'garde')) gone.push(...state.discard);
  const goneIds = new Set(gone.map(cardId));
  return {
    state,
    seat,
    hand,
    outstanding: fullDeck().filter((c) => !goneIds.has(cardId(c))),
    shortness: trackVoids ? deduceShortness(state) : null,
  };
}

/** Seats still to play in the current trick, after this one. */
function seatsAfter(ctx: Ctx): Seat[] {
  const left = 3 - ctx.state.currentTrick.length;
  const out: Seat[] = [];
  let s = ctx.seat;
  for (let i = 0; i < left; i++) {
    s = ((s + 1) % 4) as Seat;
    out.push(s);
  }
  return out;
}

function outstandingHigher(ctx: Ctx, card: Card): Card[] {
  return ctx.outstanding.filter((c) => c.suit === card.suit && c.rank > card.rank);
}

/** No card left in other hands can beat `card` in its own suit. */
function isMaster(ctx: Ctx, card: Card): boolean {
  return outstandingHigher(ctx, card).length === 0;
}

/** Could `seat` beat the trick if `best` is the card currently winning it? */
function canOvertake(ctx: Ctx, seat: Seat, best: Card, led: Card['suit'] | null): boolean {
  const sh = ctx.shortness?.[seat];
  const trumpsLeft = ctx.outstanding.some(isTrump);
  if (isTrump(best)) {
    if (sh?.noTrump) return false;
    return outstandingHigher(ctx, best).length > 0;
  }
  // A plain card is winning: beaten by a higher card of the suit, or a trump from someone void in it.
  const voidInLed = led !== null && led !== 'T' && sh?.voids.has(led as Suit);
  if (!voidInLed && outstandingHigher(ctx, best).length > 0) return true;
  if (sh?.noTrump || !trumpsLeft) return false;
  // Without void tracking, assume nobody can trump early on, and anyone might later.
  if (!ctx.shortness) return ctx.state.tricks.length >= 4;
  return !!voidInLed;
}

/** Will a trick won with `best` by `owner` stay with that camp once everyone has played? */
function holds(ctx: Ctx, trick: Play[], owner: Seat): boolean {
  const best = trick.find((p) => p.seat === owner)!.card;
  const led = ledSuit(trick);
  return seatsAfter(ctx).every((s) => sameCamp(ctx.state, s, owner) || !canOvertake(ctx, s, best, led));
}

/** How much it hurts to give up `card` in a trick we lose. */
function lossCost(card: Card): number {
  if (isTrump(card)) return card.rank === 1 ? 50 : card.rank === 21 ? 60 : 1 + card.rank / 8;
  return cardPoints(card) * 2;
}

function cheapest(cards: Card[], hand: Card[]): Card {
  // Prefer shedding from short suits: helps create voids.
  const len = (c: Card) => hand.filter((h) => h.suit === c.suit).length;
  return [...cards].sort((a, b) => lossCost(a) - lossCost(b) || len(a) - len(b))[0];
}

function richest(cards: Card[]): Card {
  // Points first; among trumps (no points) keep the high ones.
  return [...cards].sort((a, b) => {
    const pa = isTrump(a) ? (a.rank === 1 ? 10 : -a.rank / 100) : cardPoints(a);
    const pb = isTrump(b) ? (b.rank === 1 ? 10 : -b.rank / 100) : cardPoints(b);
    return pb - pa;
  })[0];
}

function chooseLead(ctx: Ctx, legal: Card[]): Card {
  const { state, seat, hand } = ctx;
  const isTaker = seat === state.taker;
  const trumps = legal.filter(isTrump);
  const plain = legal.filter((c) => !isTrump(c) && !isExcuse(c));
  const opponents = SEATS.filter((s) => !sameCamp(state, s, seat));
  const trumpsOut = ctx.outstanding.filter(isTrump).length;
  const opponentsMayTrump = (suit: Suit) =>
    opponents.some((s) => !ctx.shortness || (ctx.shortness[s].voids.has(suit) && !ctx.shortness[s].noTrump));

  // Taker with long trumps pulls the defenders' trumps first.
  if (isTaker && trumps.length >= 7 && trumpsOut > 0) {
    const master = trumps.filter((t) => isMaster(ctx, t) && t.rank !== 1).sort((a, b) => b.rank - a.rank)[0];
    if (master) return master;
    const low = trumps.filter((t) => t.rank !== 1).sort((a, b) => a.rank - b.rank)[0];
    if (low) return low;
  }
  // Cash a master card in a suit the other side can't trump yet.
  const masters = plain.filter((c) => isMaster(ctx, c) && (ctx.shortness ? !opponentsMayTrump(c.suit as Suit) : state.tricks.length < 6));
  if (masters.length > 0) return richest(masters);

  if (!isTaker && plain.length > 0 && state.taker !== null && ctx.shortness) {
    // Defense: make the taker spend trumps on a suit they've run out of.
    const takerShort = ctx.shortness[state.taker];
    const cut = plain.filter((c) => takerShort.voids.has(c.suit as Suit) && !takerShort.noTrump);
    if (cut.length > 0) return cheapest(cut, hand);
  }
  if (plain.length > 0) {
    // Low card from the longest suit, avoiding leading under our own king/queen.
    const bySuit = PLAIN_SUITS.map((s) => plain.filter((c) => c.suit === s)).filter((cs) => cs.length > 0);
    bySuit.sort((a, b) => b.length - a.length);
    return cheapest(bySuit[0], hand);
  }
  const lowTrump = trumps.filter((t) => t.rank !== 1).sort((a, b) => a.rank - b.rank)[0];
  return lowTrump ?? legal[0];
}

/** The tuned rule-based choice. Reads only public info plus the hand of `state.turn`. */
export function heuristicCard(state: TarotState, trackVoids: boolean): Card {
  const legal = legalPlays(state);
  if (legal.length === 1) return legal[0];
  const ctx = makeCtx(state, trackVoids);
  const { seat, hand } = ctx;
  const trick = state.currentTrick;
  const excuse = legal.find(isExcuse);
  const options = legal.filter((c) => !isExcuse(c));

  // Never keep the Excuse for the last trick, where it would be lost.
  if (excuse && hand.length === 2) return excuse;
  if (options.length === 0) return legal[0];

  if (trick.length === 0) return chooseLead(ctx, options);

  const winner = trickWinner(trick);
  const partnerWinning = sameCamp(state, winner, seat);
  if (partnerWinning && holds(ctx, trick, winner)) return richest(options);

  const winningMoves = options.filter((c) => trickWinner([...trick, { seat, card: c }]) === seat);
  const safeWins = winningMoves.filter((c) => holds(ctx, [...trick, { seat, card: c }], seat));
  const trickValue = trick.reduce((sum, p) => sum + cardPoints(p.card), 0);
  if (safeWins.length > 0) {
    // Cheapest sure win -- unless the Petit can win it, which banks 4.5 points.
    const petit = safeWins.find((c) => isTrump(c) && c.rank === 1);
    if (petit) return petit;
    return [...safeWins].sort((a, b) => (isTrump(a) ? 100 + a.rank : a.rank) - (isTrump(b) ? 100 + b.rank : b.rank))[0];
  }
  if (!partnerWinning && winningMoves.length > 0 && trickValue >= 4) {
    // Worth fighting for even if it may be overtaken: go in with the strongest card (never the Petit).
    const fight = winningMoves.filter((c) => !(isTrump(c) && c.rank === 1)).sort((a, b) => (isTrump(b) ? 100 + b.rank : b.rank) - (isTrump(a) ? 100 + a.rank : a.rank))[0];
    if (fight) return fight;
  }
  const loser = cheapest(options, hand);
  // Use the Excuse to save a valuable card we'd otherwise have to give up.
  if (excuse && lossCost(loser) >= 5 && !partnerWinning) return excuse;
  return loser;
}

// ---------------------------------------------------------------------------
// Card play: Monte Carlo (expert)

const MC_SAMPLES = 20;

/**
 * Deals the cards this seat can't see to the other hands (and the unseen
 * aside pile), consistently with what's been deduced: known voids, the shown
 * chien being with the taker. Returns null if the random fill got stuck.
 */
function determinize(state: TarotState, seat: Seat, rng: RNG): TarotState | null {
  const ctx = makeCtx(state, true);
  const shortness = ctx.shortness!;
  const contract = state.contract as Contract;
  const taker = state.taker as Seat;
  const shownChien = contract === 'petite' || contract === 'garde';
  const asideUnknown = !(shownChien && seat === taker);

  type Dest = Seat | 'aside';
  const capacity = new Map<Dest, number>();
  for (const s of SEATS) if (s !== seat) capacity.set(s, state.hands[s].length);
  if (asideUnknown) capacity.set('aside', CHIEN_SIZE);

  const chienIds = new Set(shownChien ? state.chien.map(cardId) : []);
  const allowed = (card: Card, dest: Dest): boolean => {
    if (dest === 'aside') {
      if (!shownChien) return true;
      return !isForbiddenDiscard(card);
    }
    if (shownChien && chienIds.has(cardId(card)) && dest !== taker) return false;
    const sh = shortness[dest];
    if (isTrump(card)) return !sh.noTrump;
    if (isExcuse(card)) return true;
    return !sh.voids.has(card.suit as Suit);
  };

  const cards = ctx.outstanding.map((c) => ({ c, r: rng() }));
  const destsOf = (card: Card) => [...capacity.keys()].filter((d) => allowed(card, d));
  cards.sort((a, b) => destsOf(a.c).length - destsOf(b.c).length || a.r - b.r);

  const hands = state.hands.map((h) => [...h]);
  for (const s of SEATS) if (s !== seat) hands[s] = [];
  const aside: Card[] = [];
  for (const { c } of cards) {
    const open = destsOf(c).filter((d) => (capacity.get(d) ?? 0) > 0);
    if (open.length === 0) return null;
    const dest = open[Math.floor(rng() * open.length)];
    capacity.set(dest, capacity.get(dest)! - 1);
    if (dest === 'aside') aside.push(c);
    else hands[dest].push(c);
  }
  return { ...state, hands, discard: asideUnknown ? aside : state.discard };
}

function playOut(state: TarotState): TarotState {
  let s = state;
  while (s.phase === 'playing') s = applyPlay(s, heuristicCard(s, true));
  return s;
}

function monteCarloCard(state: TarotState, rng: RNG): Card {
  const legal = legalPlays(state);
  if (legal.length === 1) return legal[0];
  const seat = state.turn;
  const totals = legal.map(() => 0);
  let samples = 0;
  for (let i = 0; i < MC_SAMPLES * 3 && samples < MC_SAMPLES; i++) {
    const world = determinize(state, seat, rng);
    if (!world) continue;
    samples++;
    legal.forEach((card, k) => {
      const end = playOut(applyPlay(world, card));
      const score = scoreDeal(end);
      // Seat score decides; card points break ties between equally-won deals.
      const pts = sameCamp(end, seat, score.taker) ? score.takerPoints : 91 - score.takerPoints;
      totals[k] += score.seatScores[seat] + pts / 10;
    });
  }
  if (samples === 0) return heuristicCard(state, true);
  let best = 0;
  for (let k = 1; k < legal.length; k++) if (totals[k] > totals[best]) best = k;
  return legal[best];
}

export function chooseCard(state: TarotState, level: BotLevel, rng: RNG): Card {
  const legal = legalPlays(state);
  if (legal.length === 1) return legal[0];
  switch (level) {
    case 'easy':
      return rng() < 0.4 ? legal[Math.floor(rng() * legal.length)] : heuristicCard(state, false);
    case 'medium':
      return heuristicCard(state, false);
    case 'hard':
      return heuristicCard(state, true);
    case 'expert':
      return monteCarloCard(state, rng);
  }
}

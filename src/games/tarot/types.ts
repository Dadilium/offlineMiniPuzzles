// French Tarot, 4 players, one deal per level. Seat 0 is always the human
// player; seats go counter-clockwise (0 -> 1 -> 2 -> 3), so the player to
// the "right" of the dealer in real play is simply `(dealer + 1) % 4` here.

export type Seat = 0 | 1 | 2 | 3;

/** S/H/D/C = spades, hearts, diamonds, clubs; T = trump (atout); X = the Excuse. */
export type Suit = 'S' | 'H' | 'D' | 'C';

export type Card =
  /** rank 1-10 pips, 11 Jack (Valet), 12 Cavalier, 13 Queen (Dame), 14 King (Roi). */
  | { suit: Suit; rank: number }
  /** rank 1 (le Petit) to 21. */
  | { suit: 'T'; rank: number }
  | { suit: 'X'; rank: 0 };

export type Contract = 'petite' | 'garde' | 'garde_sans' | 'garde_contre';
export type Bid = 'pass' | Contract;

export interface Play {
  seat: Seat;
  card: Card;
}

export interface CompletedTrick {
  plays: Play[];
  winner: Seat;
}

export type Phase =
  /** Each seat bids once, in turn, starting right of the dealer. */
  | 'bidding'
  /** Petite/Garde taker has the chien in hand and must discard 6 cards. */
  | 'discard'
  | 'playing'
  /** All 18 tricks played -- `scoreDeal` gives the result. */
  | 'done'
  /** Everyone passed -- the deal is void and must be redealt. */
  | 'all_passed';

export interface TarotState {
  dealer: Seat;
  hands: Card[][];
  /** The 6-card kitty as dealt. Kept for display/scoring after it's used. */
  chien: Card[];
  bids: Array<Bid | null>;
  phase: Phase;
  /** Whose turn it is to bid / discard / play. */
  turn: Seat;
  taker: Seat | null;
  contract: Contract | null;
  /** The 6 cards the taker put aside (Petite/Garde), or the chien itself
   * (Garde sans -> taker's camp, Garde contre -> defense's camp). */
  discard: Card[];
  currentTrick: Play[];
  tricks: CompletedTrick[];
}

export interface DealScore {
  taker: Seat;
  contract: Contract;
  oudlers: number;
  /** Card points won by the taker's camp, after the Excuse exchange (out of 91). */
  takerPoints: number;
  pointsNeeded: number;
  takerWon: boolean;
  /** Positive score for the taker if they won, negative if they lost. Each defender gets -takerScore / 3. */
  takerScore: number;
  /** Per-seat score; always sums to 0. */
  seatScores: [number, number, number, number];
}

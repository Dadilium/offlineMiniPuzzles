import { canSpell, slotCells } from './generation';
import type { RNG } from './generation';
import type { Cell, WordWheelLevel } from './types';

// Pure game rules. Nothing here touches React, storage or the dictionary
// module directly -- the accepted-word set is passed in, so every rule can
// be checked on small fixtures (see __scripts__/engine.check.ts).

/** Drags shorter than this are ignored silently (a stray tap, not a guess). */
export const MIN_SUBMIT_LENGTH = 3;
/** Every this-many bonus words found (across all levels) earns one hint. */
export const BONUS_WORDS_PER_HINT = 10;

export interface WordWheelPlayerState {
  /** Indices into `level.slots` that are fully shown, sorted. */
  found: number[];
  /** Bonus words found on this level, in the order found. */
  bonus: string[];
  /** The subset of `bonus` found again on a replayed board: they already
   * counted toward hints on an earlier play, so they don't count again. */
  repeatBonus: string[];
  /** Cells shown by hints ("r,c"), sorted. */
  revealed: string[];
  /** Current wheel order -- shuffles persist across app restarts. */
  wheel: string[];
}

export type SubmitOutcome =
  | { kind: 'target'; slotIndex: number }
  | { kind: 'bonus'; word: string }
  | { kind: 'already-found'; slotIndex: number }
  | { kind: 'already-bonus'; word: string }
  | { kind: 'invalid' }
  | { kind: 'too-short' };

export interface SubmitResult {
  outcome: SubmitOutcome;
  state: WordWheelPlayerState;
}

export interface HintResult {
  state: WordWheelPlayerState;
  cell: Cell;
  /** Slots the reveal completed -- shown as found, like a solved word. */
  completedSlots: number[];
}

export const cellKey = ({ r, c }: Cell): string => `${r},${c}`;

const sortedNumbers = (values: Iterable<number>) => [...new Set(values)].sort((a, b) => a - b);
const sortedKeys = (values: Iterable<string>) => [...new Set(values)].sort();

export function initialPlayerState(level: WordWheelLevel): WordWheelPlayerState {
  return { found: [], bonus: [], repeatBonus: [], revealed: [], wheel: [...level.letters] };
}

/** Every grid cell's letter, keyed "r,c". */
export function cellLetters(level: WordWheelLevel): Map<string, string> {
  const letters = new Map<string, string>();
  for (const slot of level.slots) slotCells(slot).forEach((cell, k) => letters.set(cellKey(cell), slot.word[k]));
  return letters;
}

/** Cells the player can currently read: found words plus hint reveals. */
export function visibleCells(state: WordWheelPlayerState, level: WordWheelLevel): Set<string> {
  const visible = new Set(state.revealed);
  for (const index of state.found) slotCells(level.slots[index]).forEach((cell) => visible.add(cellKey(cell)));
  return visible;
}

/** Unfound slots whose every cell is visible -- completed by hints and
 * crossing words, without the player typing them. */
function completedByVisibility(found: readonly number[], visible: ReadonlySet<string>, level: WordWheelLevel): number[] {
  const foundSet = new Set(found);
  return level.slots
    .map((slot, index) => ({ slot, index }))
    .filter(({ slot, index }) => !foundSet.has(index) && slotCells(slot).every((cell) => visible.has(cellKey(cell))))
    .map(({ index }) => index);
}

export function isLevelComplete(state: WordWheelPlayerState, level: WordWheelLevel): boolean {
  return state.found.length === level.slots.length;
}

/**
 * Classifies a finished drag and returns the next state. `validWords` is the
 * level language's accepted-word set (see wordbanks). Order matters: a grid
 * word is always a target, never a bonus, even though it's also valid.
 */
export function submitWord(
  state: WordWheelPlayerState,
  level: WordWheelLevel,
  word: string,
  validWords: ReadonlySet<string>
): SubmitResult {
  if (word.length < MIN_SUBMIT_LENGTH) return { outcome: { kind: 'too-short' }, state };
  if (!canSpell(word, level.letters.join(''))) return { outcome: { kind: 'invalid' }, state };

  const slotIndex = level.slots.findIndex((slot) => slot.word === word);
  if (slotIndex >= 0) {
    if (state.found.includes(slotIndex)) return { outcome: { kind: 'already-found', slotIndex }, state };
    // Finding a word can complete crossing words whose other letters were
    // already shown by hints -- those count as found too.
    const found = [...state.found, slotIndex];
    const visible = visibleCells({ ...state, found }, level);
    const next = { ...state, found: sortedNumbers([...found, ...completedByVisibility(found, visible, level)]) };
    return { outcome: { kind: 'target', slotIndex }, state: next };
  }

  if (!validWords.has(word)) return { outcome: { kind: 'invalid' }, state };
  if (state.bonus.includes(word)) return { outcome: { kind: 'already-bonus', word }, state };
  return { outcome: { kind: 'bonus', word }, state: { ...state, bonus: [...state.bonus, word] } };
}

/**
 * Reveals the first hidden letter of a random unfound word -- a word's
 * first letter is the most useful clue, and later hints walk along the same
 * word only if the random pick lands on it again. Returns null when every
 * word is already found (nothing to reveal).
 */
export function revealHint(state: WordWheelPlayerState, level: WordWheelLevel, rng: RNG): HintResult | null {
  const visible = visibleCells(state, level);
  const candidates = level.slots
    .map((slot, index) => ({ index, hidden: slotCells(slot).find((cell) => !visible.has(cellKey(cell))) }))
    .filter((entry): entry is { index: number; hidden: Cell } => !state.found.includes(entry.index) && !!entry.hidden);
  if (candidates.length === 0) return null;

  const { hidden: cell } = candidates[Math.floor(rng() * candidates.length)];
  const revealed = sortedKeys([...state.revealed, cellKey(cell)]);
  const completedSlots = completedByVisibility(state.found, visibleCells({ ...state, revealed }, level), level);
  return {
    state: { ...state, revealed, found: sortedNumbers([...state.found, ...completedSlots]) },
    cell,
    completedSlots,
  };
}

/** A new wheel order, always different from the current one when the
 * letters allow it (a "shuffle" that changes nothing reads as a bug). */
export function shuffleWheel(wheel: readonly string[], rng: RNG): string[] {
  if (new Set(wheel).size < 2) return [...wheel];
  const current = wheel.join('');
  for (let attempt = 0; attempt < 10; attempt++) {
    const next = [...wheel];
    for (let i = next.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [next[i], next[j]] = [next[j], next[i]];
    }
    if (next.join('') !== current) return next;
  }
  // Ten identical shuffles in a row is near-impossible; rotating by one is
  // still a visible change and never equals the original.
  return [...wheel.slice(1), wheel[0]];
}

/** Hints earned by moving the lifetime bonus count from `before` to `after`. */
export function hintsEarnedForBonus(before: number, after: number): number {
  return Math.max(0, Math.floor(after / BONUS_WORDS_PER_HINT) - Math.floor(before / BONUS_WORDS_PER_HINT));
}

/** Bonus words found toward the next earned hint, 0..BONUS_WORDS_PER_HINT-1. */
export function bonusProgress(lifetimeBonus: number): number {
  return lifetimeBonus % BONUS_WORDS_PER_HINT;
}

/**
 * Repairs a persisted state against its level: drops out-of-range or
 * duplicate indices, cells that aren't in the grid, bonus words that are
 * grid words, and a wheel that isn't a permutation of the level's letters.
 * Pure; a corrupt blob degrades to whatever part is still valid, never crashes.
 */
export function sanitizePlayerState(raw: unknown, level: WordWheelLevel): WordWheelPlayerState {
  const fresh = initialPlayerState(level);
  if (!raw || typeof raw !== 'object') return fresh;
  const value = raw as Partial<Record<keyof WordWheelPlayerState, unknown>>;
  const strings = (input: unknown) => (Array.isArray(input) ? input.filter((x): x is string => typeof x === 'string') : []);

  const found = Array.isArray(value.found)
    ? sortedNumbers(value.found.filter((i): i is number => Number.isInteger(i) && i >= 0 && i < level.slots.length))
    : [];
  const gridCells = cellLetters(level);
  const revealed = sortedKeys(strings(value.revealed).filter((key) => gridCells.has(key)));
  const gridWords = new Set(level.slots.map((slot) => slot.word));
  const wheelLetters = level.letters.join('');
  const bonus = [...new Set(strings(value.bonus))].filter((word) => !gridWords.has(word) && canSpell(word, wheelLetters));
  const bonusSet = new Set(bonus);
  const repeatBonus = [...new Set(strings(value.repeatBonus))].filter((word) => bonusSet.has(word));
  const wheel = strings(value.wheel);
  const isPermutation = wheel.length === level.letters.length && [...wheel].sort().join('') === [...level.letters].sort().join('');

  return { found, bonus, repeatBonus, revealed, wheel: isPermutation ? wheel : fresh.wheel };
}

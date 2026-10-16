import { hintsEarnedForBonus, initialPlayerState, sanitizePlayerState, type WordWheelPlayerState } from '../engine';
import type { WordWheelLevel } from '../types';

/** Word Wheel's slice of the shared progress store (`custom`). */
export interface WordWheelCustom {
  /** In-progress board per level. Missing = untouched (fresh state). */
  playerByLevel: Record<number, WordWheelPlayerState>;
  /** Bonus words found across every level and daily, ever -- every 10 earn a hint. */
  lifetimeBonus: number;
  /**
   * Bonus words already credited, per level ("12") or daily ("daily:345").
   * Never cleared by a level reset or replay, so finding the same bonus
   * word again on a replayed board can't farm hints.
   */
  creditedBonus: Record<string, string[]>;
}

export const DEFAULT_CUSTOM: WordWheelCustom = { playerByLevel: {}, lifetimeBonus: 0, creditedBonus: {} };

export function playerStateFor(custom: WordWheelCustom, level: WordWheelLevel, levelIndex: number): WordWheelPlayerState {
  return custom.playerByLevel[levelIndex] ?? initialPlayerState(level);
}

export function withPlayerState(custom: WordWheelCustom, levelIndex: number, state: WordWheelPlayerState): WordWheelCustom {
  return { ...custom, playerByLevel: { ...custom.playerByLevel, [levelIndex]: state } };
}

export function withoutPlayerState(custom: WordWheelCustom, levelIndex: number): WordWheelCustom {
  const { [levelIndex]: _dropped, ...rest } = custom.playerByLevel;
  return { ...custom, playerByLevel: rest };
}

export interface BonusCredit {
  custom: WordWheelCustom;
  /** False when this board already credited the word on an earlier play. */
  counted: boolean;
  hintsEarned: number;
}

/**
 * Credits one bonus word toward hints, once per (board, word). Returns the
 * same `custom`, uncounted, for a word this board already credited.
 */
export function creditBonusWord(custom: WordWheelCustom, boardKey: string, word: string): BonusCredit {
  const credited = custom.creditedBonus[boardKey] ?? [];
  if (credited.includes(word)) return { custom, counted: false, hintsEarned: 0 };
  const lifetimeBonus = custom.lifetimeBonus + 1;
  return {
    custom: {
      ...custom,
      lifetimeBonus,
      creditedBonus: { ...custom.creditedBonus, [boardKey]: [...credited, word] },
    },
    counted: true,
    hintsEarned: hintsEarnedForBonus(custom.lifetimeBonus, lifetimeBonus),
  };
}

/** Repairs a persisted `custom` against the levels that still exist. */
export function sanitizeCustom(raw: unknown, generatedLevels: Record<number, WordWheelLevel>): WordWheelCustom {
  const parsed = (raw ?? {}) as Partial<Record<keyof WordWheelCustom, unknown>>;
  const rawPlayers = (parsed.playerByLevel ?? {}) as Record<string, unknown>;
  const playerByLevel: Record<number, WordWheelPlayerState> = {};
  for (const [key, level] of Object.entries(generatedLevels)) {
    if (rawPlayers[key] !== undefined) playerByLevel[Number(key)] = sanitizePlayerState(rawPlayers[key], level);
  }

  const rawCredited = (parsed.creditedBonus ?? {}) as Record<string, unknown>;
  const creditedBonus: Record<string, string[]> = {};
  for (const [key, words] of Object.entries(rawCredited)) {
    if (Array.isArray(words)) creditedBonus[key] = words.filter((word): word is string => typeof word === 'string');
  }

  const lifetime = Number(parsed.lifetimeBonus);
  return {
    playerByLevel,
    lifetimeBonus: Number.isInteger(lifetime) && lifetime >= 0 ? lifetime : 0,
    creditedBonus,
  };
}

import { TIER_BANDS, tierForRating, type DifficultyTier } from '../../../state/difficultyTiers';

/** 0-100, starts around the middle-low so early levels are gentle. */
export type SkillRating = number;

export const INITIAL_SKILL_RATING: SkillRating = 20;

const MIN_RATING = 0;
const MAX_RATING = 100;
/** Small per-level step so the curve moves gradually, never spikes. */
const STEP = 3;

export interface LevelResult {
  hintsUsed: number;
  skipped: boolean;
}

/**
 * Pure reducer: given the previous rating and how the last level went,
 * returns the next rating. Same shape as every other game's reducer here --
 * a skip nudges down harder, 2+ hints nudges down, a hint-free solve nudges
 * up, and 1 hint holds steady.
 */
export function nextSkillRating(prev: SkillRating, result: LevelResult): SkillRating {
  let delta = 0;
  if (result.skipped) delta = -STEP * 2;
  else if (result.hintsUsed >= 2) delta = -STEP;
  else if (result.hintsUsed === 0) delta = STEP;

  return Math.max(MIN_RATING, Math.min(MAX_RATING, prev + delta));
}

export interface GenerationParams {
  tier: DifficultyTier;
  /** Letters on the wheel = length of the root word every level contains. */
  rootLength: number;
  /** Grid words, root included. */
  wordCount: number;
  /** Shortest grid word. Dropping 3-letter words removes the easy finds. */
  minWordLength: number;
  /** Grid bounds -- what still fits a portrait phone at a readable cell size.
   * Wider than tall: the space left above the wheel is landscape-shaped on
   * every phone (e.g. ~343x250pt on an iPhone SE). */
  maxRows: number;
  maxCols: number;
}

interface TierSpec {
  rootLength: readonly [number, number];
  wordCount: readonly [number, number];
  minWordLength: number;
  maxRows: number;
  maxCols: number;
}

/**
 * Tuned against generation/__scripts__/sweep.ts -- do not hand-adjust these
 * without rerunning it. Each range is walked from its low end at the bottom
 * of the tier's rating band to its high end at the top, so difficulty climbs
 * smoothly inside a tier instead of jumping at tier boundaries.
 */
const TIER_SPECS: Readonly<Record<Exclude<DifficultyTier, 'infernal'>, TierSpec>> = {
  easy: { rootLength: [4, 5], wordCount: [3, 5], minWordLength: 3, maxRows: 7, maxCols: 7 },
  medium: { rootLength: [5, 6], wordCount: [5, 7], minWordLength: 3, maxRows: 8, maxCols: 9 },
  hard: { rootLength: [6, 7], wordCount: [7, 10], minWordLength: 3, maxRows: 9, maxCols: 10 },
  expert: { rootLength: [7, 7], wordCount: [9, 12], minWordLength: 4, maxRows: 10, maxCols: 11 },
};

/** Word Wheel offers the 4 standard tiers; a rating past 100 can't happen
 * (the reducer caps at 100), but clamp anyway rather than index a missing tier. */
function specTier(rating: SkillRating): Exclude<DifficultyTier, 'infernal'> {
  const tier = tierForRating(Math.min(MAX_RATING, rating));
  return tier === 'infernal' ? 'expert' : tier;
}

export function tierKeyFor(rating: SkillRating): Exclude<DifficultyTier, 'infernal'> {
  return specTier(rating);
}

/** 0 at the bottom of the rating's tier band, 1 at the top. */
function progressInTier(rating: SkillRating, tier: DifficultyTier): number {
  const [min, max] = TIER_BANDS[tier];
  return max === min ? 0 : Math.max(0, Math.min(1, (rating - min) / (max - min)));
}

const lerpInt = ([min, max]: readonly [number, number], t: number) => Math.round(min + (max - min) * t);

export function difficultyParams(rating: SkillRating): GenerationParams {
  const tier = specTier(rating);
  const spec = TIER_SPECS[tier];
  const t = progressInTier(rating, tier);
  return {
    tier,
    rootLength: lerpInt(spec.rootLength, t),
    wordCount: lerpInt(spec.wordCount, t),
    minWordLength: spec.minWordLength,
    maxRows: spec.maxRows,
    maxCols: spec.maxCols,
  };
}

/** Root words tried per generation before giving up -- most fail fast
 * (too few sub-words), so this is cheap even when it runs out. */
export const ROOT_ATTEMPTS = 120;
/** Full layouts tried per accepted root; the most compact one wins. */
export const LAYOUT_ATTEMPTS = 16;

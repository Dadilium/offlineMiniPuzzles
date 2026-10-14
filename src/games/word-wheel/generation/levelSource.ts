import type { WordWheelLevel } from '../types';
import { difficultyParams, ROOT_ATTEMPTS, tierKeyFor, type SkillRating } from './difficulty';
import { generateWordWheelLevel, type GenerateFailure, type GenerateSuccess } from './generator';
import { mulberry32, seedFromLevelIndex } from './rng';
import { SAFE_BOARDS } from './safeBoards';
import type { WordWheelLanguage } from './wordbanks';

/**
 * Pure function of (levelIndex, skillRating, language, recentFingerprints):
 * the seed comes solely from the level index, so replaying an index with the
 * same history rebuilds the same puzzle. Callers persist the level once
 * created rather than re-deriving it, since rating and app language move on.
 */
export function createLevelForIndex(
  levelIndex: number,
  skillRating: SkillRating,
  language: WordWheelLanguage,
  recentFingerprints: readonly string[]
): GenerateSuccess | GenerateFailure {
  const rng = mulberry32(seedFromLevelIndex(levelIndex));
  return generateWordWheelLevel(rng, difficultyParams(skillRating), language, recentFingerprints, ROOT_ATTEMPTS);
}

/**
 * Same as `createLevelForIndex`, but never fails. The sweep never saw the
 * first stage fail, so the rest is a safety net: drop the recent-wheels
 * constraint, then a fresh seed at the SAME rating with 4x the budget, and
 * only then a precomputed board for the player's tier and language (see
 * safeBoards.ts) -- never an easier tier's board, per CLAUDE.md.
 */
export function createLevelForIndexRobust(
  levelIndex: number,
  skillRating: SkillRating,
  language: WordWheelLanguage,
  recentFingerprints: readonly string[]
): WordWheelLevel {
  const attempts: Array<() => GenerateSuccess | GenerateFailure> = [
    () => createLevelForIndex(levelIndex, skillRating, language, recentFingerprints),
    () => createLevelForIndex(levelIndex, skillRating, language, []),
    () =>
      generateWordWheelLevel(
        mulberry32(seedFromLevelIndex(levelIndex, 1)),
        difficultyParams(skillRating),
        language,
        [],
        ROOT_ATTEMPTS * 4
      ),
  ];
  for (const attempt of attempts) {
    const result = attempt();
    if ('level' in result) return result.level;
  }
  return SAFE_BOARDS[language][tierKeyFor(skillRating)];
}

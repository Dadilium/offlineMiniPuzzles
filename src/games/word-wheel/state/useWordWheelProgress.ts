import { useCallback } from 'react';
import { composeProviders, dailyFromRobust, toDailyStoreConfig } from '../../../daily/dailyStore';
import i18n from '../../../i18n';
import { createProgressStore, type DifficultyControls, type ProgressStore, type ProgressStoreConfig } from '../../../state/createProgressStore';
import { revealHint, shuffleWheel, type HintResult, type WordWheelPlayerState } from '../engine';
import {
  createLevelForIndexRobust,
  fingerprintWordWheel,
  INITIAL_SKILL_RATING,
  nextSkillRating,
  type SkillRating,
  type WordWheelLanguage,
} from '../generation';
import type { WordWheelLevel } from '../types';
import { isWordWheelLevel } from './levelGuard';
import {
  creditBonusWord,
  type BonusCredit,
  DEFAULT_CUSTOM,
  playerStateFor,
  sanitizeCustom,
  withoutPlayerState,
  withPlayerState,
  type WordWheelCustom,
} from './progressRules';

const STORAGE_KEY = '@signal-arcade/word-wheel/progress/v1';

/** App language and dictionary language are the same 'en'/'fr' set; anything else defaults to English. */
function currentLanguage(): WordWheelLanguage {
  return i18n.language === 'fr' ? 'fr' : 'en';
}

const config: ProgressStoreConfig<WordWheelLevel, WordWheelCustom> = {
  storageKey: STORAGE_KEY,
  initialSkillRating: INITIAL_SKILL_RATING,
  nextSkillRating: (prev, input) => nextSkillRating(prev as SkillRating, input as { hintsUsed: number; skipped: boolean }),
  isValidLevel: isWordWheelLevel,
  generate: (levelIndex, skillRating, recentFingerprints) =>
    createLevelForIndexRobust(levelIndex, skillRating as SkillRating, currentLanguage(), recentFingerprints),
  fingerprint: (level) => fingerprintWordWheel(level.language, level.letters),
  defaultCustom: () => DEFAULT_CUSTOM,
  sanitizeCustom,
  // A fresh level starts untouched; nothing global to update.
  onLevelGenerated: (custom, _level, levelIndex) => withoutPlayerState(custom, levelIndex),
  resetLevelCustom: (custom, _level, levelIndex) => withoutPlayerState(custom, levelIndex),
};

const store = createProgressStore(config);
// Daily Puzzle boards: same shape and rules, keyed by day number, with no
// per-player history -- every player of a language gets the same board.
const dailyStore = createProgressStore(
  toDailyStoreConfig(
    config,
    'word-wheel',
    dailyFromRobust((idx, rating, recent) => createLevelForIndexRobust(idx, rating as SkillRating, currentLanguage(), recent))
  )
);

export interface WordWheelProgressValue {
  ready: boolean;
  /** Pure lookup -- undefined until `ensureLevel` has generated this index. */
  levelFor: (levelIndex: number) => WordWheelLevel | undefined;
  /** Generates (and persists) a level if missing. Call from effects/handlers, never render. */
  ensureLevel: (levelIndex: number) => void;
  /** The level's current board (fresh if untouched); undefined until generated. */
  playerStateFor: (levelIndex: number) => WordWheelPlayerState | undefined;
  /** Persists a board produced by the engine (a submitted word). */
  savePlayerState: (levelIndex: number, state: WordWheelPlayerState) => void;
  /** Reveals one letter and counts the hint. Null if nothing is left to reveal. */
  giveHint: (levelIndex: number) => HintResult | null;
  shuffle: (levelIndex: number) => void;
  /** Credits a bonus word once per board (see progressRules.creditBonusWord). */
  creditBonusWord: (boardKey: string, word: string) => Omit<BonusCredit, 'custom'>;
  lifetimeBonus: number;
  levelsCompleted: Set<number>;
  levelsSkipped: Set<number>;
  tutorialsSeen: Set<string>;
  skillRating: SkillRating;
  resetLevel: (levelIndex: number) => void;
  markLevelComplete: (levelIndex: number) => void;
  markLevelSkipped: (levelIndex: number) => void;
  markTutorialSeen: (key: string) => void;
  /** Wipes everything this game stored -- Settings > Game Progress reset. */
  resetAllProgress: () => void;
  difficulty: DifficultyControls;
}

export const WordWheelProgressProvider = composeProviders(store.Provider, dailyStore.Provider);

export function useWordWheelProgress(): WordWheelProgressValue {
  return useBoundProgress(store.useProgress());
}

/** Same API, backed by the Daily Puzzle store -- `levelIndex` is the day number.
 * Bonus credit always goes through the regular store (see GameScreen), so
 * dailies and levels share one lifetime count. */
export function useWordWheelDailyProgress(): WordWheelProgressValue {
  return useBoundProgress(dailyStore.useProgress());
}

function useBoundProgress(s: ProgressStore<WordWheelLevel, WordWheelCustom>): WordWheelProgressValue {
  const { getCurrent, commit, levelFor, custom } = s;

  const statusFor = useCallback(
    (levelIndex: number): WordWheelPlayerState | undefined => {
      const level = levelFor(levelIndex);
      return level ? playerStateFor(custom, level, levelIndex) : undefined;
    },
    [levelFor, custom]
  );

  const savePlayerState = useCallback(
    (levelIndex: number, state: WordWheelPlayerState) => {
      const current = getCurrent();
      if (!current.generatedLevels[levelIndex]) return;
      commit({ ...current, custom: withPlayerState(current.custom, levelIndex, state) });
    },
    [getCurrent, commit]
  );

  const giveHint = useCallback(
    (levelIndex: number): HintResult | null => {
      const current = getCurrent();
      const level = current.generatedLevels[levelIndex];
      if (!level) return null;
      const result = revealHint(playerStateFor(current.custom, level, levelIndex), level, Math.random);
      if (!result) return null;
      commit({
        ...current,
        custom: withPlayerState(current.custom, levelIndex, result.state),
        hintsUsedByLevel: { ...current.hintsUsedByLevel, [levelIndex]: (current.hintsUsedByLevel[levelIndex] ?? 0) + 1 },
      });
      return result;
    },
    [getCurrent, commit]
  );

  const shuffle = useCallback(
    (levelIndex: number) => {
      const current = getCurrent();
      const level = current.generatedLevels[levelIndex];
      if (!level) return;
      const state = playerStateFor(current.custom, level, levelIndex);
      commit({ ...current, custom: withPlayerState(current.custom, levelIndex, { ...state, wheel: shuffleWheel(state.wheel, Math.random) }) });
    },
    [getCurrent, commit]
  );

  const credit = useCallback(
    (boardKey: string, word: string): Omit<BonusCredit, 'custom'> => {
      const current = getCurrent();
      const { custom: next, counted, hintsEarned } = creditBonusWord(current.custom, boardKey, word);
      if (next !== current.custom) commit({ ...current, custom: next });
      return { counted, hintsEarned };
    },
    [getCurrent, commit]
  );

  return {
    ready: s.ready,
    levelFor,
    ensureLevel: s.ensureLevel,
    playerStateFor: statusFor,
    savePlayerState,
    giveHint,
    shuffle,
    creditBonusWord: credit,
    lifetimeBonus: custom.lifetimeBonus,
    levelsCompleted: s.levelsCompleted,
    levelsSkipped: s.levelsSkipped,
    tutorialsSeen: s.tutorialsSeen,
    skillRating: s.skillRating as SkillRating,
    resetLevel: s.resetLevel,
    markLevelComplete: s.markLevelComplete,
    markLevelSkipped: s.markLevelSkipped,
    markTutorialSeen: s.markTutorialSeen,
    resetAllProgress: s.resetAllProgress,
    difficulty: s.difficulty,
  };
}

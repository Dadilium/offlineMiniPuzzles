import { useCallback } from 'react';
import { createProgressStore, type DifficultyControls, type ProgressStore, type ProgressStoreConfig } from '../../../state/createProgressStore';
import { isDifficultyTier, tierForRating, type DifficultyTier } from '../../../state/difficultyTiers';
import { createDeal, nextSeat } from '../engine';
import { seedFromLevelIndex } from '../rng';
import type { Seat, TarotState } from '../types';

const STORAGE_KEY = '@signal-arcade/tarot/progress/v1';

/** A level is one deal. The cards follow from the seed; the tier sets how strong the bots are. */
export interface TarotLevel {
  seed: number;
  dealer: Seat;
  tier: DifficultyTier;
}

export interface TarotDealInProgress {
  state: TarotState;
  /** How many times this level was redealt after everyone passed. */
  redeals: number;
}

export interface TarotResult {
  won: boolean;
  /** The human's own score for the deal. */
  score: number;
}

interface TarotCustom {
  /** The deal being played (or just finished) per level, so leaving and coming back resumes it. */
  dealByLevel: Record<number, TarotDealInProgress>;
  resultByLevel: Record<number, TarotResult>;
}

export const INITIAL_SKILL_RATING = 20;
const WIN_STEP = 5;
const LOSS_STEP = 2;

/** Winning a deal climbs toward the next tier; losing one slips back a little. */
export function nextTarotSkillRating(prev: number, input: { [key: string]: unknown }): number {
  const delta = input.won === true ? WIN_STEP : input.won === false ? -LOSS_STEP : 0;
  return Math.max(0, Math.min(100, prev + delta));
}

function isValidLevel(level: unknown): level is TarotLevel {
  const l = level as TarotLevel | null;
  return !!l && typeof l.seed === 'number' && typeof l.dealer === 'number' && isDifficultyTier(l.tier);
}

const PHASES = new Set(['bidding', 'discard', 'playing', 'done', 'all_passed']);

function isValidDealState(raw: unknown): raw is TarotState {
  const s = raw as TarotState | null;
  return (
    !!s &&
    PHASES.has(s.phase) &&
    Array.isArray(s.hands) &&
    s.hands.length === 4 &&
    s.hands.every(Array.isArray) &&
    Array.isArray(s.chien) &&
    Array.isArray(s.bids) &&
    Array.isArray(s.discard) &&
    Array.isArray(s.currentTrick) &&
    Array.isArray(s.tricks) &&
    typeof s.turn === 'number'
  );
}

/** A fresh deal for this level -- `redeals` picks a new shuffle after an all-pass. */
export function dealFor(level: TarotLevel, redeals: number): TarotState {
  let dealer = level.dealer;
  for (let i = 0; i < redeals; i++) dealer = nextSeat(dealer);
  return createDeal(redeals === 0 ? level.seed : seedFromLevelIndex(level.seed, redeals), dealer);
}

const config: ProgressStoreConfig<TarotLevel, TarotCustom> = {
  storageKey: STORAGE_KEY,
  initialSkillRating: INITIAL_SKILL_RATING,
  nextSkillRating: (prev, input) => nextTarotSkillRating(prev, input),
  extraSkillInputs: (levelIndex, state, phase) => (phase === 'complete' ? { won: state.custom.resultByLevel[levelIndex]?.won } : {}),
  isValidLevel,
  generate: (levelIndex, skillRating) => ({
    seed: seedFromLevelIndex(levelIndex, 7781),
    dealer: (levelIndex % 4) as Seat,
    tier: tierForRating(skillRating),
  }),
  fingerprint: (level) => String(level.seed),
  defaultCustom: () => ({ dealByLevel: {}, resultByLevel: {} }),
  sanitizeCustom: (raw, generatedLevels) => {
    const parsed = (raw ?? {}) as Partial<Record<keyof TarotCustom, Record<string, unknown>>>;
    const dealByLevel: Record<number, TarotDealInProgress> = {};
    const resultByLevel: Record<number, TarotResult> = {};
    for (const key of Object.keys(generatedLevels)) {
      const idx = Number(key);
      const deal = parsed.dealByLevel?.[key] as TarotDealInProgress | undefined;
      if (deal && typeof deal.redeals === 'number' && isValidDealState(deal.state)) dealByLevel[idx] = deal;
      const result = parsed.resultByLevel?.[key] as TarotResult | undefined;
      if (result && typeof result.won === 'boolean' && typeof result.score === 'number') resultByLevel[idx] = result;
    }
    return { dealByLevel, resultByLevel };
  },
  onLevelGenerated: (custom) => custom,
  resetLevelCustom: (custom, _level, levelIndex) => {
    if (!(levelIndex in custom.dealByLevel)) return custom;
    const dealByLevel = { ...custom.dealByLevel };
    delete dealByLevel[levelIndex];
    return { ...custom, dealByLevel };
  },
};

const store = createProgressStore(config);

export const TarotProgressProvider = store.Provider;

interface TarotProgressContextValue {
  ready: boolean;
  levelFor: (levelIndex: number) => TarotLevel | undefined;
  ensureLevel: (levelIndex: number) => void;
  dealByLevel: Record<number, TarotDealInProgress>;
  resultByLevel: Record<number, TarotResult>;
  levelsCompleted: Set<number>;
  levelsSkipped: Set<number>;
  tutorialsSeen: Set<string>;
  /** Starts this level's deal if it has none yet. No-op until the level is generated. */
  startDeal: (levelIndex: number) => void;
  /** Replaces this level's deal state (after a bid, discard or card). */
  updateDeal: (levelIndex: number, next: TarotState) => void;
  /** Everyone passed: shuffle again, with the next dealer. */
  redeal: (levelIndex: number) => void;
  /** Records the deal's result and marks the level complete. */
  finishDeal: (levelIndex: number, result: TarotResult) => void;
  resetLevel: (levelIndex: number) => void;
  markTutorialSeen: (key: string) => void;
  resetAllProgress: () => void;
  difficulty: DifficultyControls;
}

export function useTarotProgress(): TarotProgressContextValue {
  return useBound(store.useProgress());
}

function useBound(s: ProgressStore<TarotLevel, TarotCustom>): TarotProgressContextValue {
  const { getCurrent, commit, markLevelComplete } = s;

  const setDeal = useCallback(
    (levelIndex: number, deal: TarotDealInProgress) => {
      const current = getCurrent();
      commit({ ...current, custom: { ...current.custom, dealByLevel: { ...current.custom.dealByLevel, [levelIndex]: deal } } });
    },
    [getCurrent, commit]
  );

  const startDeal = useCallback(
    (levelIndex: number) => {
      const current = getCurrent();
      const level = current.generatedLevels[levelIndex];
      if (!level || current.custom.dealByLevel[levelIndex]) return;
      setDeal(levelIndex, { state: dealFor(level, 0), redeals: 0 });
    },
    [getCurrent, setDeal]
  );

  const updateDeal = useCallback(
    (levelIndex: number, next: TarotState) => {
      const deal = getCurrent().custom.dealByLevel[levelIndex];
      if (deal) setDeal(levelIndex, { ...deal, state: next });
    },
    [getCurrent, setDeal]
  );

  const redeal = useCallback(
    (levelIndex: number) => {
      const current = getCurrent();
      const level = current.generatedLevels[levelIndex];
      const deal = current.custom.dealByLevel[levelIndex];
      if (!level || !deal) return;
      const redeals = deal.redeals + 1;
      setDeal(levelIndex, { state: dealFor(level, redeals), redeals });
    },
    [getCurrent, setDeal]
  );

  const finishDeal = useCallback(
    (levelIndex: number, result: TarotResult) => {
      const current = getCurrent();
      // Only the deal just finished keeps its full state (for the result
      // screen); older finished deals are dropped so storage stays small.
      const dealByLevel: Record<number, TarotDealInProgress> = {};
      for (const [key, deal] of Object.entries(current.custom.dealByLevel)) {
        const idx = Number(key);
        if (idx === levelIndex || deal.state.phase !== 'done') dealByLevel[idx] = deal;
      }
      commit({ ...current, custom: { dealByLevel, resultByLevel: { ...current.custom.resultByLevel, [levelIndex]: result } } });
      markLevelComplete(levelIndex);
    },
    [getCurrent, commit, markLevelComplete]
  );

  return {
    ready: s.ready,
    levelFor: s.levelFor,
    ensureLevel: s.ensureLevel,
    dealByLevel: s.custom.dealByLevel,
    resultByLevel: s.custom.resultByLevel,
    levelsCompleted: s.levelsCompleted,
    levelsSkipped: s.levelsSkipped,
    tutorialsSeen: s.tutorialsSeen,
    startDeal,
    updateDeal,
    redeal,
    finishDeal,
    resetLevel: s.resetLevel,
    markTutorialSeen: s.markTutorialSeen,
    resetAllProgress: s.resetAllProgress,
    difficulty: s.difficulty,
  };
}

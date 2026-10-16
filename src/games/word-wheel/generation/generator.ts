import type { WordWheelLevel } from '../types';
import { LAYOUT_ATTEMPTS, type GenerationParams } from './difficulty';
import { fingerprintWordWheel } from './fingerprint';
import { layoutDensity, layoutWords, transposeLayout, type Layout } from './layout';
import { rootPool, subWords } from './letters';
import { isDistinctFrom } from './related';
import { pick, shuffled, type RNG } from './rng';
import type { WordWheelLanguage } from './wordbanks';

export interface GenerateSuccess {
  level: WordWheelLevel;
  attempts: number;
  fingerprint: string;
}

export interface GenerateFailure {
  attempts: number;
}

/**
 * Preference order for the non-root words: grouped by length, shuffled
 * inside each group, then dealt longest-first round-robin. The grid gets a
 * spread of lengths instead of filling up with whichever length has the most
 * candidates (usually 3-4 letters), and long words -- the hardest to fit --
 * get their turn early while the grid is still open.
 */
function preferenceOrder(rng: RNG, words: readonly string[]): string[] {
  const groups = new Map<number, string[]>();
  for (const word of words) {
    const group = groups.get(word.length);
    if (group) group.push(word);
    else groups.set(word.length, [word]);
  }
  const queues = [...groups.keys()].sort((a, b) => b - a).map((length) => shuffled(rng, groups.get(length) as string[]));
  const out: string[] = [];
  while (queues.some((queue) => queue.length > 0)) {
    for (const queue of queues) {
      const next = queue.shift();
      if (next) out.push(next);
    }
  }
  return out;
}

/** Interlock (crossings per word) and tightness, weighted equally. */
function layoutQuality(layout: Layout): number {
  return layout.crossings / layout.slots.length + layoutDensity(layout);
}

function bestLayout(
  rng: RNG,
  root: string,
  others: readonly string[],
  params: GenerationParams,
  language: WordWheelLanguage
): Layout | null {
  const limits = { maxRows: params.maxRows, maxCols: params.maxCols };
  const distinct = (word: string, placed: readonly string[]) => isDistinctFrom(word, placed, language);
  let best: Layout | null = null;
  for (let attempt = 0; attempt < LAYOUT_ATTEMPTS; attempt++) {
    const layout = layoutWords(rng, [root, ...preferenceOrder(rng, others)], params.wordCount, limits, distinct);
    if (layout && (!best || layoutQuality(layout) > layoutQuality(best))) best = layout;
  }
  if (!best) return null;
  // The anchor always starts across; flipping half the grids on the
  // diagonal keeps the root from always being a horizontal word.
  const fitsTransposed = best.cols <= params.maxRows && best.rows <= params.maxCols;
  return fitsTransposed && rng() < 0.5 ? transposeLayout(best) : best;
}

/** Wheel order: a shuffle of the root that doesn't spell any full-wheel
 * grid word (the root or one of its anagrams) around the circle from any
 * starting letter -- the wheel has no fixed start. */
function wheelLetters(rng: RNG, root: string, layout: Layout): string[] {
  const fullWords = layout.slots.map((slot) => slot.word).filter((word) => word.length === root.length);
  for (let attempt = 0; attempt < 20; attempt++) {
    const letters = shuffled(rng, [...root]);
    const ring = letters.join('').repeat(2);
    if (!fullWords.some((word) => ring.includes(word))) return letters;
  }
  // Only reachable for roots like "AAAA" with no distinct order; the
  // target lists hold none, so any shuffle is as good as another.
  return shuffled(rng, [...root]);
}

/**
 * Picks a root word of the tier's length (its letters become the wheel),
 * finds every grid-eligible word it contains, then lays the root plus
 * `wordCount - 1` of them out as a connected crossword within the tier's
 * grid bounds. A root with too few sub-words, or whose words won't lay out
 * at full count, is discarded for another root -- the level always has
 * the tier's full word count, never fewer.
 */
export function generateWordWheelLevel(
  rng: RNG,
  params: GenerationParams,
  language: WordWheelLanguage,
  recentFingerprints: readonly string[] = [],
  maxRootAttempts: number
): GenerateSuccess | GenerateFailure {
  const roots = rootPool(language, params.rootLength);
  if (roots.length === 0) return { attempts: 0 };
  const recent = new Set(recentFingerprints);

  for (let attempt = 1; attempt <= maxRootAttempts; attempt++) {
    const root = pick(rng, roots);
    const fingerprint = fingerprintWordWheel(language, [...root]);
    if (recent.has(fingerprint)) continue;

    // The root's own inflections ("CARS" for root "CAR") can never join it.
    const others = subWords(language, root, params.minWordLength).filter(
      (word) => word !== root && isDistinctFrom(word, [root], language)
    );
    if (others.length < params.wordCount - 1) continue;

    const layout = bestLayout(rng, root, others, params, language);
    if (!layout) continue;

    return {
      level: { language, letters: wheelLetters(rng, root, layout), rows: layout.rows, cols: layout.cols, slots: layout.slots },
      attempts: attempt,
      fingerprint,
    };
  }

  return { attempts: maxRootAttempts };
}

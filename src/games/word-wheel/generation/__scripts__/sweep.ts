/**
 * Measures generation per difficulty: success rate, root attempts, time,
 * grid size, density and word-length mix -- the numbers TIER_SPECS in
 * difficulty.ts is tuned against. Prints one sample grid per rating so a
 * layout can be eyeballed. Kept for future use per CLAUDE.md.
 *
 * Run with: npx tsx src/games/word-wheel/generation/__scripts__/sweep.ts [levels=300] [en|fr]
 */
import { difficultyParams, ROOT_ATTEMPTS } from '../difficulty';
import { generateWordWheelLevel } from '../generator';
import { layoutDensity, slotCells } from '../layout';
import { mulberry32, seedFromLevelIndex } from '../rng';
import type { WordWheelLanguage } from '../wordbanks';
import type { WordWheelLevel } from '../../types';

const LEVELS = Number(process.argv[2] ?? 300);
const LANGUAGES: WordWheelLanguage[] = process.argv[3] ? [process.argv[3] as WordWheelLanguage] : ['en', 'fr'];
const RATINGS = [0, 20, 39, 40, 50, 59, 60, 70, 79, 80, 90, 100];

function render(level: WordWheelLevel): string {
  const grid = Array.from({ length: level.rows }, () => new Array<string>(level.cols).fill('·'));
  for (const slot of level.slots) slotCells(slot).forEach(({ r, c }, k) => (grid[r][c] = slot.word[k]));
  return grid.map((row) => '    ' + row.join(' ')).join('\n');
}

const percentile = (values: number[], p: number) => [...values].sort((a, b) => a - b)[Math.floor((values.length - 1) * p)];
const mean = (values: number[]) => values.reduce((sum, v) => sum + v, 0) / Math.max(1, values.length);

for (const language of LANGUAGES) {
  console.log(`\n=== ${language} (${LEVELS} levels per rating) ===`);
  for (const rating of RATINGS) {
    const params = difficultyParams(rating);
    const times: number[] = [];
    const attempts: number[] = [];
    const sizes: number[] = [];
    const densities: number[] = [];
    const lengths = new Map<number, number>();
    const fingerprints = new Set<string>();
    let failures = 0;
    let sample: WordWheelLevel | null = null;
    let maxRows = 0;
    let maxCols = 0;

    for (let i = 0; i < LEVELS; i++) {
      const started = performance.now();
      const result = generateWordWheelLevel(mulberry32(seedFromLevelIndex(i)), params, language, [], ROOT_ATTEMPTS);
      times.push(performance.now() - started);
      attempts.push(result.attempts);
      if (!('level' in result)) {
        failures++;
        continue;
      }
      const { level } = result;
      sample = sample ?? level;
      fingerprints.add(result.fingerprint);
      sizes.push(level.rows * level.cols);
      maxRows = Math.max(maxRows, level.rows);
      maxCols = Math.max(maxCols, level.cols);
      densities.push(layoutDensity({ rows: level.rows, cols: level.cols, slots: level.slots, crossings: 0 }));
      for (const slot of level.slots) lengths.set(slot.word.length, (lengths.get(slot.word.length) ?? 0) + 1);
    }

    const totalWords = [...lengths.values()].reduce((sum, n) => sum + n, 0);
    const mix = [...lengths.keys()]
      .sort((a, b) => a - b)
      .map((length) => `${length}:${Math.round(((lengths.get(length) ?? 0) / totalWords) * 100)}%`)
      .join(' ');
    console.log(
      `rating ${String(rating).padStart(3)} ${params.tier.padEnd(6)} root ${params.rootLength} words ${params.wordCount} ` +
        `min ${params.minWordLength} | fail ${failures} | attempts avg ${mean(attempts).toFixed(1)} p95 ${percentile(attempts, 0.95)} ` +
        `| ms avg ${mean(times).toFixed(1)} p95 ${percentile(times, 0.95).toFixed(1)} max ${Math.max(...times).toFixed(1)} ` +
        `| grid max ${maxRows}x${maxCols} (limit ${params.maxRows}x${params.maxCols}) density ${mean(densities).toFixed(2)} ` +
        `| unique wheels ${fingerprints.size} | ${mix}`
    );
    if (sample && [0, 50, 70, 100].includes(rating)) {
      console.log(`  sample: wheel ${sample.letters.join('')} -> ${sample.slots.map((s) => s.word).join(' ')}`);
      console.log(render(sample));
    }
  }
}

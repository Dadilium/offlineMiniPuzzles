import type { WordWheelLanguage } from './wordbanks';

/**
 * A level's identity for the recent-levels history is its wheel: the same
 * letters twice in a row feel like a repeat even with a different grid, and
 * the same letters always yield the same pool of findable words. Sorted, so
 * the wheel's shuffle order doesn't matter.
 */
export function fingerprintWordWheel(language: WordWheelLanguage, letters: readonly string[]): string {
  return `${language}:${[...letters].sort().join('')}`;
}

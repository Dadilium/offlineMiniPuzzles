import type { WordWheelLanguage } from './generation/wordbanks';

export interface Cell {
  r: number;
  c: number;
}

export type Orientation = 'across' | 'down';

/** One grid word: where its first letter sits and which way it reads. */
export interface WordSlot {
  word: string;
  row: number;
  col: number;
  orientation: Orientation;
}

export interface WordWheelLevel {
  /** The dictionary the level was built from -- bonus words are checked
   * against this, not the app's current language, so switching language
   * mid-level never changes what the wheel accepts. */
  language: WordWheelLanguage;
  /** Wheel letters in their starting order (one entry per letter, so a
   * double letter appears twice). */
  letters: string[];
  rows: number;
  cols: number;
  /** Sorted in reading order (row, then col, across before down), so
   * indices are stable and match how the player scans the grid. */
  slots: WordSlot[];
}

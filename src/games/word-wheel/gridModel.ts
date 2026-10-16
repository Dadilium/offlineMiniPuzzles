import { cellKey, type WordWheelPlayerState } from './engine';
import { flightDuration, landingDelay, type Rect } from './flight';
import { slotCells } from './generation';
import type { WordWheelLevel } from './types';

// Pure view model for the crossword grid: what each cell shows, where it
// sits, and when it should animate. The grid component only renders this.

export type CellStatus = 'hidden' | 'revealed' | 'found';

export interface GridCell {
  key: string;
  r: number;
  c: number;
  letter: string;
  status: CellStatus;
}

/** Cells shrink to fit the box, but never grow past this -- a 3-word easy
 * grid shouldn't turn into giant tiles. */
export const MAX_CELL_SIZE = 44;
/** Space between neighbouring tiles, as a share of the cell. */
export const CELL_GAP_RATIO = 0.08;

export function gridCellSize(rows: number, cols: number, width: number, height: number): number {
  if (rows <= 0 || cols <= 0 || width <= 0 || height <= 0) return 0;
  return Math.max(1, Math.floor(Math.min(MAX_CELL_SIZE, width / cols, height / rows)));
}

/** Every letter cell, in reading order, with what it currently shows. */
export function gridCells(level: WordWheelLevel, state: WordWheelPlayerState): GridCell[] {
  const foundCells = new Set(state.found.flatMap((index) => slotCells(level.slots[index]).map(cellKey)));
  const revealed = new Set(state.revealed);
  const cells = new Map<string, GridCell>();
  for (const slot of level.slots) {
    slotCells(slot).forEach((cell, k) => {
      const key = cellKey(cell);
      if (cells.has(key)) return;
      const status: CellStatus = foundCells.has(key) ? 'found' : revealed.has(key) ? 'revealed' : 'hidden';
      cells.set(key, { key, r: cell.r, c: cell.c, letter: slot.word[k], status });
    });
  }
  return [...cells.values()].sort((a, b) => a.r - b.r || a.c - b.c);
}

/** Tile rect inside the grid (cell box minus the gap), grid-local. */
export function cellRect(r: number, c: number, size: number): Rect {
  const gap = size * CELL_GAP_RATIO;
  return { x: c * size + gap / 2, y: r * size + gap / 2, width: size - gap, height: size - gap };
}

/**
 * When each cell should animate after `found` grows from `before` to
 * `after`:
 * - the cells of `landingSlot` (the word just typed) at the moment its
 *   letter lands -- including crossings that were already filled, which get
 *   a bump so the landing still reads;
 * - cells of other words completed as a side effect (their last hidden
 *   letters came from hints), right after the typed word has landed.
 * Keyed by cell; a cell missing from the map animates immediately.
 */
export function landingDelays(
  level: WordWheelLevel,
  before: readonly number[],
  after: readonly number[],
  landingSlot: number | null
): Map<string, number> {
  const delays = new Map<string, number>();
  const landingCells = landingSlot === null ? [] : slotCells(level.slots[landingSlot]);
  landingCells.forEach((cell, index) => delays.set(cellKey(cell), landingDelay(index)));

  const settled = flightDuration(landingCells.length);
  const previous = new Set(before);
  for (const index of after) {
    if (previous.has(index) || index === landingSlot) continue;
    for (const cell of slotCells(level.slots[index])) {
      const key = cellKey(cell);
      if (!delays.has(key)) delays.set(key, settled);
    }
  }
  return delays;
}

/** Win wave: cells bounce in a diagonal sweep from the top-left. */
export const WAVE_STAGGER_MS = 45;

export function waveDelay(r: number, c: number): number {
  return (r + c) * WAVE_STAGGER_MS;
}

/** Wheel size bounds: big enough to drag 7 letters comfortably, small
 * enough to leave the grid most of a short phone's height. */
export const MIN_WHEEL_DIAMETER = 180;
export const MAX_WHEEL_DIAMETER = 260;

/** Wheel diameter for the board's box: ~58% of the width, at most ~36% of
 * the height. The action buttons sit in their own row below, so nothing
 * needs to fit beside the wheel. */
export function wheelDiameterFor(width: number, height: number): number {
  return Math.round(Math.max(MIN_WHEEL_DIAMETER, Math.min(MAX_WHEEL_DIAMETER, width * 0.58, height * 0.36)));
}

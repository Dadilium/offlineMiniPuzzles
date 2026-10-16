import type { Cell, Orientation, WordSlot } from '../types';
import type { RNG } from './rng';

export interface LayoutLimits {
  maxRows: number;
  maxCols: number;
}

export interface Layout {
  rows: number;
  cols: number;
  /** Reading order: row, then col, across before down. */
  slots: WordSlot[];
  /** Cells shared by an across and a down word. */
  crossings: number;
}

// Working state is mutated while one layout is built, then discarded --
// every exported function takes plain inputs and returns a fresh Layout.
interface CellState {
  letter: string;
  across: boolean;
  down: boolean;
}

interface Working {
  cells: Map<number, CellState>;
  slots: WordSlot[];
  minR: number;
  maxR: number;
  minC: number;
  maxC: number;
  crossings: number;
}

interface Candidate {
  slot: WordSlot;
  crossings: number;
  score: number;
}

// Coordinates go negative while a layout grows in every direction; the
// offset keeps them packed in one integer key. Grids never get near 64.
const OFFSET = 64;
const SPAN = 256;
const keyOf = (r: number, c: number) => (r + OFFSET) * SPAN + (c + OFFSET);

const step = (orientation: Orientation) => (orientation === 'across' ? { dr: 0, dc: 1 } : { dr: 1, dc: 0 });
const perpendicular = (orientation: Orientation): Orientation => (orientation === 'across' ? 'down' : 'across');

export function slotCells(slot: WordSlot): Cell[] {
  const { dr, dc } = step(slot.orientation);
  return Array.from(slot.word, (_, k) => ({ r: slot.row + dr * k, c: slot.col + dc * k }));
}

/**
 * Crossings this placement would make, or -1 if it breaks a rule:
 * - every shared cell already holds the same letter, from a word running
 *   the other way (no two words overlap along the same line);
 * - the cells just before and after the word are empty (it doesn't extend
 *   or touch another word end-to-end);
 * - each new cell has empty neighbours on both sides across the word, so
 *   no accidental 2-letter words form between parallel words;
 * - the grid stays within the limits;
 * - it crosses at least one word, so the grid stays connected.
 */
function evaluate(working: Working, slot: WordSlot, limits: LayoutLimits): number {
  const { word, row, col, orientation } = slot;
  const { dr, dc } = step(orientation);
  const length = word.length;
  if (working.cells.has(keyOf(row - dr, col - dc))) return -1;
  if (working.cells.has(keyOf(row + dr * length, col + dc * length))) return -1;

  const endR = row + dr * (length - 1);
  const endC = col + dc * (length - 1);
  const height = Math.max(working.maxR, endR) - Math.min(working.minR, row) + 1;
  const width = Math.max(working.maxC, endC) - Math.min(working.minC, col) + 1;
  if (height > limits.maxRows || width > limits.maxCols) return -1;

  let crossings = 0;
  for (let k = 0; k < length; k++) {
    const r = row + dr * k;
    const c = col + dc * k;
    const existing = working.cells.get(keyOf(r, c));
    if (existing) {
      if (existing.letter !== word[k] || existing[orientation]) return -1;
      crossings++;
    } else if (working.cells.has(keyOf(r + dc, c + dr)) || working.cells.has(keyOf(r - dc, c - dr))) {
      return -1;
    }
  }
  return crossings > 0 ? crossings : -1;
}

function place(working: Working, slot: WordSlot, crossings: number): void {
  slotCells(slot).forEach(({ r, c }, k) => {
    const key = keyOf(r, c);
    const cell = working.cells.get(key) ?? { letter: slot.word[k], across: false, down: false };
    cell[slot.orientation] = true;
    working.cells.set(key, cell);
    working.minR = Math.min(working.minR, r);
    working.maxR = Math.max(working.maxR, r);
    working.minC = Math.min(working.minC, c);
    working.maxC = Math.max(working.maxC, c);
  });
  working.slots.push(slot);
  working.crossings += crossings;
}

/**
 * Every legal placement of `word` crossing the current grid, scored: more
 * crossings first (a denser, more interlocked grid reads like a real
 * crossword), then the smallest resulting area, then the shape closest to
 * the limits' own aspect ratio (so a portrait budget grows a portrait grid).
 */
function candidatesFor(working: Working, word: string, limits: LayoutLimits): Candidate[] {
  const seen = new Set<string>();
  const out: Candidate[] = [];
  const aspect = limits.maxRows / limits.maxCols;
  for (const existing of working.slots) {
    const orientation = perpendicular(existing.orientation);
    const { dr, dc } = step(orientation);
    slotCells(existing).forEach(({ r, c }, j) => {
      for (let i = 0; i < word.length; i++) {
        if (word[i] !== existing.word[j]) continue;
        const slot: WordSlot = { word, row: r - dr * i, col: c - dc * i, orientation };
        const id = `${slot.row},${slot.col},${orientation}`;
        if (seen.has(id)) continue;
        seen.add(id);
        const crossings = evaluate(working, slot, limits);
        if (crossings < 0) continue;
        const height = Math.max(working.maxR, slot.row + dr * (word.length - 1)) - Math.min(working.minR, slot.row) + 1;
        const width = Math.max(working.maxC, slot.col + dc * (word.length - 1)) - Math.min(working.minC, slot.col) + 1;
        const score = crossings * 12 - height * width - 4 * Math.abs(height - width * aspect);
        out.push({ slot, crossings, score });
      }
    });
  }
  return out;
}

/** Near-best candidates are equally good; picking among them at random
 * (seeded) is what makes two levels with similar words look different. */
const SCORE_TOLERANCE = 3;

function choose(rng: RNG, candidates: Candidate[]): Candidate {
  const best = Math.max(...candidates.map((candidate) => candidate.score));
  const top = candidates.filter((candidate) => candidate.score >= best - SCORE_TOLERANCE);
  return top[Math.floor(rng() * top.length)];
}

function reading(a: WordSlot, b: WordSlot): number {
  return a.row - b.row || a.col - b.col || (a.orientation === b.orientation ? 0 : a.orientation === 'across' ? -1 : 1);
}

function finish(working: Working): Layout {
  return {
    rows: working.maxR - working.minR + 1,
    cols: working.maxC - working.minC + 1,
    slots: working.slots
      .map((slot) => ({ ...slot, row: slot.row - working.minR, col: slot.col - working.minC }))
      .sort(reading),
    crossings: working.crossings,
  };
}

/** Whether `word` may join a grid that already holds `placed` (e.g. no
 * plural of a word that's already there). Layout-agnostic: purely about the words. */
export type WordFilter = (word: string, placed: readonly string[]) => boolean;

const anyWord: WordFilter = () => true;

/**
 * Lays out `words[0]` (the anchor -- the full-wheel root word) plus the
 * next `wordCount - 1` words of `words` that fit and pass `accepts`, in
 * preference order.
 * A word that doesn't fit yet is retried after later words are placed (they
 * may open a crossing for it), so a word is only skipped when nothing can
 * make room. Returns null when fewer than `wordCount` words fit -- the
 * caller tries another layout or root, never accepts a smaller grid.
 */
export function layoutWords(
  rng: RNG,
  words: readonly string[],
  wordCount: number,
  limits: LayoutLimits,
  accepts: WordFilter = anyWord
): Layout | null {
  const [anchor, ...rest] = words;
  if (!anchor) return null;
  const orientation: Orientation = anchor.length <= limits.maxCols ? 'across' : 'down';
  if (orientation === 'down' && anchor.length > limits.maxRows) return null;

  const working: Working = { cells: new Map(), slots: [], minR: 0, maxR: 0, minC: 0, maxC: 0, crossings: 0 };
  place(working, { word: anchor, row: 0, col: 0, orientation }, 0);

  let pending = rest;
  let progressed = true;
  while (working.slots.length < wordCount && progressed && pending.length > 0) {
    progressed = false;
    const stillPending: string[] = [];
    for (const word of pending) {
      if (working.slots.length >= wordCount) break;
      // Rejected for good, not retried: the words already placed never leave.
      if (!accepts(word, working.slots.map((slot) => slot.word))) continue;
      const candidates = candidatesFor(working, word, limits);
      if (candidates.length === 0) {
        stillPending.push(word);
        continue;
      }
      const chosen = choose(rng, candidates);
      place(working, chosen.slot, chosen.crossings);
      progressed = true;
    }
    pending = stillPending;
  }

  return working.slots.length === wordCount ? finish(working) : null;
}

/** Swaps rows and columns -- same crossings, mirrored on the diagonal. */
export function transposeLayout(layout: Layout): Layout {
  return {
    rows: layout.cols,
    cols: layout.rows,
    slots: layout.slots
      .map((slot) => ({ word: slot.word, row: slot.col, col: slot.row, orientation: perpendicular(slot.orientation) }))
      .sort(reading),
    crossings: layout.crossings,
  };
}

/** Letter cells / bounding-box area: higher = tighter, more crossword-like. */
export function layoutDensity(layout: Layout): number {
  const cells = new Set(layout.slots.flatMap((slot) => slotCells(slot).map(({ r, c }) => r * SPAN + c)));
  return cells.size / (layout.rows * layout.cols);
}

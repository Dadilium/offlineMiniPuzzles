/**
 * Checks gridModel.ts and flight.ts: cell sizing, cell status (hidden /
 * revealed / found, shared crossings counted once), tile rects, the landing
 * schedule for a typed word and for words it completes, and the flight arc.
 * Kept for future use per CLAUDE.md.
 *
 * Run with: npx tsx src/games/word-wheel/__scripts__/gridModel.check.ts
 */
import { initialPlayerState, submitWord } from '../engine';
import { flightDuration, flightPose, landingDelay, FLIGHT_MS, FLIGHT_STAGGER_MS } from '../flight';
import { cellRect, gridCellSize, gridCells, landingDelays, waveDelay, wheelDiameterFor, MAX_CELL_SIZE } from '../gridModel';
import type { WordWheelLevel } from '../types';

function assert(condition: boolean, message: string): void {
  if (!condition) throw new Error(`FAILED: ${message}`);
  console.log(`ok: ${message}`);
}

//   B R A I N
//   · A · · A
//   · N · · B
const level: WordWheelLevel = {
  language: 'en',
  letters: ['N', 'I', 'B', 'R', 'A'],
  rows: 3,
  cols: 5,
  slots: [
    { word: 'BRAIN', row: 0, col: 0, orientation: 'across' },
    { word: 'RAN', row: 0, col: 1, orientation: 'down' },
    { word: 'NAB', row: 0, col: 4, orientation: 'down' },
  ],
};
const valid = new Set(['BRAIN', 'RAN', 'NAB']);

// --- sizing ---------------------------------------------------------------
assert(gridCellSize(3, 5, 300, 300) === MAX_CELL_SIZE, 'small grids cap at MAX_CELL_SIZE');
assert(gridCellSize(11, 10, 340, 300) === 27, 'large grids shrink to the tighter axis');
assert(gridCellSize(3, 5, 0, 300) === 0, 'no space yet (before layout) -> 0');
assert(MAX_CELL_SIZE >= 44, 'max cell stays a comfortable tap/read size');

// iPhone SE (375 wide) vs a large phone vs a tablet-ish box.
// Board boxes: iPhone SE, iPhone 16, a Pro Max, then the clamps.
assert(wheelDiameterFor(375, 470) === 180, 'iPhone SE: held at the drag-comfort minimum');
assert(wheelDiameterFor(393, 560) === 202, 'iPhone 16: ~20% smaller than v1 (257)');
assert(wheelDiameterFor(440, 680) === 245, 'large phone: ~58% of the width');
assert(wheelDiameterFor(800, 1000) === 260 && wheelDiameterFor(300, 300) === 180, 'clamped to 180-260');

// --- cells -----------------------------------------------------------------
const fresh = initialPlayerState(level);
const cells = gridCells(level, fresh);
assert(cells.length === 9, 'shared crossing cells are counted once (5 + 2 + 2)');
assert(cells.every((cell) => cell.status === 'hidden'), 'fresh level: every cell hidden');
assert(cells[0].key === '0,0' && cells[0].letter === 'B', 'cells come in reading order with their letter');
const afterRan = submitWord(fresh, level, 'RAN', valid).state;
const statusOf = (state: typeof fresh, key: string) => gridCells(level, state).find((cell) => cell.key === key)?.status;
assert(statusOf(afterRan, '0,1') === 'found' && statusOf(afterRan, '2,1') === 'found', 'found word cells are found');
assert(statusOf(afterRan, '0,0') === 'hidden', 'other cells stay hidden');
assert(statusOf({ ...fresh, revealed: ['0,0'] }, '0,0') === 'revealed', 'hinted cells are revealed');
assert(statusOf({ ...afterRan, revealed: ['0,1'] }, '0,1') === 'found', 'found wins over revealed');

const rect = cellRect(2, 3, 40);
assert(rect.x > 120 && rect.x < 124 && rect.width < 40 && rect.width > 34, 'tile rect sits inside its cell with a gap');

// --- landing schedule ----------------------------------------------------------
const brain = landingDelays(level, [], [0], 0);
assert(brain.get('0,0') === landingDelay(0) && brain.get('0,4') === landingDelay(4), 'typed word: each cell fills as its letter lands');
assert(landingDelay(1) - landingDelay(0) === FLIGHT_STAGGER_MS && landingDelay(0) === FLIGHT_MS, 'letters land in reading order, one stagger apart');

const crossing = landingDelays(level, [1], [0, 1], 0);
assert(crossing.get('0,1') === landingDelay(1), 'an already-filled crossing still gets its landing moment (bump)');

// NAB's A and B were hinted; typing BRAIN completes NAB as a side effect.
const sideEffect = landingDelays(level, [], [0, 2], 0);
assert(sideEffect.get('2,4') === flightDuration(5), 'a word completed by the typed word fills after the typed word lands');
assert(sideEffect.get('0,4') === landingDelay(4), 'its shared cell keeps the typed word timing');
const hintOnly = landingDelays(level, [], [2], null);
assert(hintOnly.get('0,4') === 0 && hintOnly.get('2,4') === 0, 'no typed word (hint completion): fill right away');
assert(waveDelay(2, 3) > waveDelay(0, 0), 'win wave sweeps from the top-left');

// --- flight arc -------------------------------------------------------------------
const from = { x: 100, y: 500, width: 20, height: 24 };
const to = { x: 40, y: 100, width: 36, height: 36 };
const start = flightPose(from, to, 0);
const mid = flightPose(from, to, 0.5);
const end = flightPose(from, to, 1);
assert(start.x === 110 && start.y === 512 && Math.abs(start.scale - 24 / 36) < 1e-9, 'starts on the pill letter at its size');
assert(Math.abs(end.x - 58) < 1e-9 && Math.abs(end.y - 118) < 1e-9 && Math.abs(end.scale - 1) < 1e-9, 'ends centered on the cell at full size');
assert(mid.y < (512 + 118) / 2, 'arcs upward mid-flight');

console.log('\nall grid model checks passed');

import React from 'react';
import { TutorialScene } from './components/TutorialDiagram';
import type { WordWheelLevel } from './types';

// One small board reused across the steps, same "one illustrative board,
// evolving state" approach as the other games' tutorials:
//   B R A I N
//   · A · · A
//   · N · · B
const BOARD: WordWheelLevel = {
  language: 'en',
  letters: ['B', 'R', 'A', 'I', 'N'],
  rows: 3,
  cols: 5,
  slots: [
    { word: 'BRAIN', row: 0, col: 0, orientation: 'across' },
    { word: 'RAN', row: 0, col: 1, orientation: 'down' },
    { word: 'NAB', row: 0, col: 4, orientation: 'down' },
  ],
};
// Wheel order, clockwise from the top. Paths below index into it.
const WHEEL = ['R', 'A', 'N', 'B', 'I'];

// A single combined tutorial (all steps), shown once before the player's
// first level -- gated on the shared 'all' key in tutorialsSeen. Title/desc
// text lives in locales/{en,fr}.json under `tutorial.all[i]`.
export const tutorialDiagrams: Record<string, Array<() => React.ReactElement>> = {
  all: [
    // Mid-drag: R -> A -> N, the pill spelling the word so far.
    () => <TutorialScene spec={{ wheel: { letters: WHEEL, path: [0, 1, 2] }, pill: { word: 'RAN', tone: 'building' } }} />,
    // BRAIN found and in the grid, RAN and NAB still to go.
    () => <TutorialScene spec={{ grid: { level: BOARD, found: [0] }, wheel: { letters: WHEEL, path: [] } }} />,
    // BARN isn't in the grid: a bonus word.
    () => (
      <TutorialScene
        spec={{ grid: { level: BOARD, found: [0, 1] }, wheel: { letters: WHEEL, path: [3, 1, 0, 2] }, pill: { word: 'BARN', tone: 'bonus' } }}
      />
    ),
  ],
};

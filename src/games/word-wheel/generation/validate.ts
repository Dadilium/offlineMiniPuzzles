import type { WordWheelLevel } from '../types';
import { slotCells } from './layout';
import { canSpell } from './letters';
import { areInflections } from './related';

/**
 * Every rule a playable level must satisfy, as a list of human-readable
 * problems (empty = valid). Pure. Used by the check scripts on generated
 * levels and by persistence to reject a corrupted saved level, so the two
 * can never disagree about what "valid" means.
 */
export function levelIssues(level: WordWheelLevel): string[] {
  const issues: string[] = [];
  const wheel = level.letters.join('');
  const words = level.slots.map((slot) => slot.word);

  if (new Set(words).size !== words.length) issues.push('duplicate grid word');
  words.forEach((word, i) => {
    const twin = words.slice(i + 1).find((other) => areInflections(word, other, level.language));
    if (twin) issues.push(`${word} and ${twin} are forms of the same word`);
  });
  if (!words.some((word) => word.length === wheel.length && canSpell(word, wheel))) {
    issues.push('no grid word uses every wheel letter');
  }

  // letter + which orientations cover each cell
  const cells = new Map<string, { letter: string; across: number; down: number }>();
  for (const slot of level.slots) {
    if (!canSpell(slot.word, wheel)) issues.push(`${slot.word} can't be spelled from the wheel`);
    for (const [k, { r, c }] of slotCells(slot).entries()) {
      if (r < 0 || c < 0 || r >= level.rows || c >= level.cols) {
        issues.push(`${slot.word} leaves the grid`);
        break;
      }
      const key = `${r},${c}`;
      const cell = cells.get(key) ?? { letter: slot.word[k], across: 0, down: 0 };
      if (cell.letter !== slot.word[k]) issues.push(`${slot.word} clashes at ${key}`);
      cell[slot.orientation]++;
      cells.set(key, cell);
    }
  }
  for (const [key, cell] of cells) {
    if (cell.across > 1 || cell.down > 1) issues.push(`two words overlap along one line at ${key}`);
  }

  // Every maximal run of 2+ letters, in both directions, must be exactly a
  // grid word -- this one rule catches words touching end-to-end and
  // parallel words forming accidental letter pairs.
  const slotIds = new Set(level.slots.map((slot) => `${slot.row},${slot.col},${slot.orientation}`));
  const filled = (r: number, c: number) => cells.has(`${r},${c}`);
  for (const orientation of ['across', 'down'] as const) {
    const [dr, dc] = orientation === 'across' ? [0, 1] : [1, 0];
    for (let r = 0; r < level.rows; r++) {
      for (let c = 0; c < level.cols; c++) {
        if (!filled(r, c) || filled(r - dr, c - dc) || !filled(r + dr, c + dc)) continue;
        if (!slotIds.has(`${r},${c},${orientation}`)) issues.push(`stray ${orientation} letters at ${r},${c}`);
      }
    }
  }

  // Connected: flood fill over shared cells from the first word.
  if (level.slots.length > 0) {
    const seen = new Set<number>([0]);
    const queue = [0];
    const cellSets = level.slots.map((slot) => new Set(slotCells(slot).map(({ r, c }) => `${r},${c}`)));
    while (queue.length > 0) {
      const current = queue.pop() as number;
      cellSets.forEach((set, i) => {
        if (seen.has(i) || ![...set].some((key) => cellSets[current].has(key))) return;
        seen.add(i);
        queue.push(i);
      });
    }
    if (seen.size !== level.slots.length) issues.push('grid is not connected');
  }

  // Tight bounds: no empty outer row or column.
  const rowsUsed = new Set([...cells.keys()].map((key) => Number(key.split(',')[0])));
  const colsUsed = new Set([...cells.keys()].map((key) => Number(key.split(',')[1])));
  if (!rowsUsed.has(0) || !rowsUsed.has(level.rows - 1) || !colsUsed.has(0) || !colsUsed.has(level.cols - 1)) {
    issues.push('grid has an empty border row or column');
  }

  return issues;
}

/**
 * Assertion checks for Matching Numbers' row-collapse coordinate remapping
 * and attemptMatch's bounds guard (stale selection past the last row used
 * to crash attemptMatch -- Sentry issue 152788895).
 *
 * Run with: npx tsx src/games/matching-numbers/__scripts__/engine.check.ts
 */
import { attemptMatch, remapCellAfterRowRemoval, removeRows } from '../engine';
import type { GridValue } from '../types';

function check(name: string, ok: boolean): boolean {
  console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${name}`);
  return ok;
}

const grid: GridValue[][] = [
  [1, 2, 3],
  [null, null, null],
  [4, 5, 6],
  [null, null, null],
  [7, 8, 9],
];
const removed = [1, 3];
const collapsed = removeRows(grid, removed);
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

const results = [
  check('cell above every removed row stays put', same(remapCellAfterRowRemoval({ r: 0, c: 1 }, removed), { r: 0, c: 1 })),
  check('cell shifts up by the removed rows above it', same(remapCellAfterRowRemoval({ r: 4, c: 2 }, removed), { r: 2, c: 2 })),
  check('cell in a removed row maps to null', remapCellAfterRowRemoval({ r: 3, c: 0 }, removed) === null),
  check(
    'remapped cell still points at the same number',
    [0, 2, 4].every((r) => {
      const to = remapCellAfterRowRemoval({ r, c: 1 }, removed);
      return to !== null && collapsed[to.r][to.c] === grid[r][1];
    })
  ),
  check('attemptMatch rejects an out-of-bounds cell instead of throwing', attemptMatch(collapsed, { r: 4, c: 0 }, { r: 0, c: 0 }).ok === false),
  check('attemptMatch still matches a legal pair', attemptMatch([[3, 7]], { r: 0, c: 0 }, { r: 0, c: 1 }).ok === true),
];

const failed = results.filter((ok) => !ok).length;
console.log(`\n${results.length - failed}/${results.length} checks passed`);
if (failed > 0) throw new Error(`${failed} matching numbers engine check(s) failed`);

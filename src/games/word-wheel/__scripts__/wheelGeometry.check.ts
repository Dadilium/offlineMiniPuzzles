/**
 * Checks wheelGeometry.ts: ring layout, tile <-> position mapping with
 * repeated letters, clockwise shuffle targets, hit testing (including the
 * "slide past a neighbour" margin) and the selection path rules (append,
 * step back, no reuse). Kept for future use per CLAUDE.md.
 *
 * Run with: npx tsx src/games/word-wheel/__scripts__/wheelGeometry.check.ts
 */
import {
  hitTile,
  nextPath,
  pointOnRing,
  positionAngle,
  shuffleTargetAngles,
  tilePositions,
  wheelMetrics,
  wordFromPath,
} from '../wheelGeometry';

function assert(condition: boolean, message: string): void {
  if (!condition) throw new Error(`FAILED: ${message}`);
  console.log(`ok: ${message}`);
}

const close = (a: number, b: number) => Math.abs(a - b) < 1e-6;

// --- metrics + ring ---------------------------------------------------------
for (const count of [4, 5, 6, 7]) {
  const m = wheelMetrics(300, count);
  const a = pointOnRing(positionAngle(0, count), m);
  const b = pointOnRing(positionAngle(1, count), m);
  const gap = Math.hypot(a.x - b.x, a.y - b.y) - 2 * m.tileRadius;
  assert(gap > 4, `${count} letters: neighbouring discs don't touch (gap ${gap.toFixed(1)}px)`);
  assert(m.ringRadius + m.tileRadius < 150, `${count} letters: discs stay inside the wheel`);
}
const metrics = wheelMetrics(300, 5);
const top = pointOnRing(positionAngle(0, 5), metrics);
assert(close(top.x, 150) && top.y < 150, 'position 0 is at the top');
const right = pointOnRing(positionAngle(1, 4), wheelMetrics(300, 4));
assert(right.x > 150 && close(right.y, 150), 'positions go clockwise (position 1 of 4 is on the right)');

// --- tile positions ------------------------------------------------------------
assert(tilePositions(['B', 'R', 'A'], ['B', 'R', 'A']).join() === '0,1,2', 'identity order');
assert(tilePositions(['B', 'R', 'A'], ['A', 'B', 'R']).join() === '1,2,0', 'tile -> new position after a shuffle');
assert(tilePositions(['L', 'O', 'O', 'P'], ['O', 'P', 'O', 'L']).join() === '3,0,2,1', 'repeated letters each get one position');
assert(tilePositions(['A', 'B'], ['A', 'Z']).join() === '0,1', 'a non-permutation falls back to original positions');

// --- shuffle targets ------------------------------------------------------------
const from = [0, 1, 2].map((p) => positionAngle(p, 3));
const targets = shuffleTargetAngles(from, [2, 0, 1]);
assert(
  targets.every((t, i) => t > from[i] && t - from[i] <= Math.PI * 2 + 1e-9),
  'every tile turns clockwise by at most one full turn'
);
assert(
  targets.every((t, i) => close(Math.cos(t), Math.cos(positionAngle([2, 0, 1][i], 3)))),
  'each tile lands exactly on its new position'
);
assert(
  shuffleTargetAngles(from, [0, 1, 2]).every((t, i) => close(t - from[i], Math.PI * 2)),
  'a tile keeping its position still spins a full turn (never sits still mid-shuffle)'
);

// --- hit testing -------------------------------------------------------------------
const angles = [0, 1, 2, 3, 4].map((p) => positionAngle(p, 5));
const center0 = pointOnRing(angles[0], metrics);
assert(hitTile(center0, angles, metrics) === 0, 'finger on a letter center hits it');
assert(hitTile({ x: center0.x + metrics.hitRadius * 0.9, y: center0.y }, angles, metrics) === 0, 'inside the hit radius hits');
assert(hitTile({ x: center0.x + metrics.tileRadius * 0.95, y: center0.y }, angles, metrics) === -1, 'the disc edge is a dead zone (no accidental grabs)');
assert(hitTile({ x: 150, y: 150 }, angles, metrics) === -1, 'the wheel center hits nothing');

// --- selection path ------------------------------------------------------------------
const p1 = nextPath([], 2);
assert(p1.join() === '2', 'first letter starts the path');
const same = nextPath(p1, 2);
assert(same === p1, 'staying on the last letter returns the same array');
const p3 = nextPath(nextPath(p1, 0), 4);
assert(p3.join() === '2,0,4', 'new letters append');
assert(nextPath(p3, 0).join() === '2,0', 'going back to the previous letter undoes the last one');
assert(nextPath(p3, 2) === p3, 'an earlier letter (not the previous one) is ignored -- no reuse');
assert(nextPath(p3, -1) === p3, 'empty space changes nothing');
assert(nextPath(nextPath(p3, 0), 2).join() === '2', 'stepping back repeatedly shrinks to the first letter');
assert(wordFromPath([2, 0, 4], ['N', 'I', 'B', 'R', 'A']) === 'BNA', 'word reads in path order');

console.log('\nall wheel geometry checks passed');

// Pure wheel maths, shared by the LetterWheel component and its check
// script. Functions marked 'worklet' run on the UI thread inside the drag
// gesture; they only do arithmetic on plain arrays, so the same code also
// runs under plain Node.
//
// Tiles are identified by their index in `level.letters` (stable for the
// whole level); a shuffle only moves tiles to new wheel positions.

export interface Point {
  x: number;
  y: number;
}

/** Wheel geometry for a given diameter and letter count. */
export interface WheelMetrics {
  diameter: number;
  /** Distance from the wheel center to each letter's center. */
  ringRadius: number;
  /** Visual radius of a letter disc. */
  tileRadius: number;
  /** A finger this close to a letter's center selects it. Smaller than the
   * disc, so sliding past a neighbour on the way to another letter doesn't
   * grab it by accident. */
  hitRadius: number;
  /** Thickness of the connecting line. */
  lineWidth: number;
}

export function wheelMetrics(diameter: number, count: number): WheelMetrics {
  // Discs shrink as letters crowd the ring, so 7 still don't touch.
  const tileRatio = count <= 4 ? 0.16 : count === 5 ? 0.15 : count === 6 ? 0.135 : 0.125;
  const tileRadius = diameter * tileRatio;
  return {
    diameter,
    ringRadius: diameter / 2 - tileRadius - diameter * 0.04,
    tileRadius,
    hitRadius: tileRadius * 0.85,
    lineWidth: Math.max(6, tileRadius * 0.34),
  };
}

const TAU = Math.PI * 2;

/** Angle of wheel position `position` out of `count`: position 0 at the top,
 * then clockwise. */
export function positionAngle(position: number, count: number): number {
  'worklet';
  return -Math.PI / 2 + (position / count) * TAU;
}

/** Center of a tile at `angle`, in wheel-local coordinates. */
export function pointOnRing(angle: number, metrics: WheelMetrics): Point {
  'worklet';
  const center = metrics.diameter / 2;
  return { x: center + metrics.ringRadius * Math.cos(angle), y: center + metrics.ringRadius * Math.sin(angle) };
}

/**
 * Maps each tile to its wheel position for the current `wheel` order:
 * result[tile] = position. A repeated letter can sit at either of its
 * positions; the first unused tile with that letter is assigned, which keeps
 * duplicates stable across shuffles as far as possible.
 */
export function tilePositions(letters: readonly string[], wheel: readonly string[]): number[] {
  const positions = new Array<number>(letters.length).fill(-1);
  wheel.forEach((letter, position) => {
    const tile = letters.findIndex((candidate, index) => candidate === letter && positions[index] === -1);
    if (tile >= 0) positions[tile] = position;
  });
  // A wheel that isn't a permutation of `letters` (can't happen after
  // sanitizePlayerState) falls back to the original order for the rest.
  return positions.map((position, tile) => (position === -1 ? tile : position));
}

/**
 * Target angle for each tile when moving from `from` to new positions,
 * always turning clockwise by up to one full turn: every tile travels the
 * same way round, which reads as the wheel spinning rather than letters
 * jumping.
 */
export function shuffleTargetAngles(from: readonly number[], positions: readonly number[]): number[] {
  return from.map((angle, tile) => {
    const target = positionAngle(positions[tile], positions.length);
    let delta = (target - angle) % TAU;
    if (delta <= 0.001) delta += TAU;
    return angle + delta;
  });
}

/** The tile under `point`, or -1. Nearest wins if hit areas ever overlap. */
export function hitTile(point: Point, angles: readonly number[], metrics: WheelMetrics): number {
  'worklet';
  let best = -1;
  let bestDistance = metrics.hitRadius;
  for (let tile = 0; tile < angles.length; tile++) {
    const center = pointOnRing(angles[tile], metrics);
    const distance = Math.hypot(point.x - center.x, point.y - center.y);
    if (distance <= bestDistance) {
      best = tile;
      bestDistance = distance;
    }
  }
  return best;
}

/**
 * Next selection path after the finger reaches `tile`:
 * - nothing under the finger, or the last letter again: unchanged;
 * - the letter before the last: step back (undo the last letter);
 * - an unused letter: append;
 * - any other used letter: unchanged (each letter is used at most once).
 * Returns the same array when nothing changes, so callers can compare by
 * reference to know whether to notify.
 */
export function nextPath(path: readonly number[], tile: number): readonly number[] {
  'worklet';
  if (tile < 0) return path;
  const last = path.length - 1;
  if (last >= 0 && path[last] === tile) return path;
  if (last >= 1 && path[last - 1] === tile) return path.slice(0, last);
  if (path.includes(tile)) return path;
  return [...path, tile];
}

export function wordFromPath(path: readonly number[], letters: readonly string[]): string {
  return path.map((tile) => letters[tile]).join('');
}

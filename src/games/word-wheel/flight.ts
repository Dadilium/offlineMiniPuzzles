// Timing and path for a found word's letters flying from the word pill into
// the grid. Shared by the flight overlay (which moves the letters) and the
// grid (which fills each cell the moment its letter lands), so both run off
// one schedule instead of trading callbacks. Pure; 'worklet' functions also
// run on the UI thread.

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** One letter's trip. */
export const FLIGHT_MS = 420;
/** Gap between consecutive letters taking off -- the word lands left to
 * right (or top to bottom), the way it reads. */
export const FLIGHT_STAGGER_MS = 65;
/** How high the arc rises at its midpoint, as a share of the trip length. */
const ARC_LIFT = 0.18;

/** When letter `index` lands, from take-off of the first letter. */
export function landingDelay(index: number): number {
  return index * FLIGHT_STAGGER_MS + FLIGHT_MS;
}

/** When the whole word has landed. */
export function flightDuration(length: number): number {
  return length === 0 ? 0 : landingDelay(length - 1);
}

/**
 * Where a letter is at progress `t` (0..1, already eased) between the
 * centers of `from` and `to`: a straight line lifted into an arc, so letters
 * swoop instead of sliding. `scale` goes from the source letter's size to
 * the cell's.
 */
export function flightPose(from: Rect, to: Rect, t: number): { x: number; y: number; scale: number } {
  'worklet';
  const fromX = from.x + from.width / 2;
  const fromY = from.y + from.height / 2;
  const toX = to.x + to.width / 2;
  const toY = to.y + to.height / 2;
  const distance = Math.hypot(toX - fromX, toY - fromY);
  const lift = Math.sin(Math.PI * t) * distance * ARC_LIFT;
  const startScale = to.height > 0 ? from.height / to.height : 1;
  return {
    x: fromX + (toX - fromX) * t,
    y: fromY + (toY - fromY) * t - lift,
    scale: startScale + (1 - startScale) * t,
  };
}

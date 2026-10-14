/**
 * Games that shipped (or were tested) at some point and have since been
 * removed from the app for good. Their code is gone, but players may still
 * have their saved progress on the device or inside an older backup file --
 * this is the one list that keeps that leftover data from lingering.
 *
 * Daily results (`@signal-arcade/daily/results/v1`) are deliberately NOT
 * touched: solved days of a retired game still count toward the player's
 * daily streak history.
 */
export const RETIRED_GAME_IDS: readonly string[] = ['relay', 'tents-and-trees'];

const RETIRED_KEY_PREFIXES = RETIRED_GAME_IDS.map((id) => `@signal-arcade/${id}/`);

/** True for any storage key owned by a retired game (progress, daily boards...). */
export function isRetiredGameKey(key: string): boolean {
  return RETIRED_KEY_PREFIXES.some((prefix) => key.startsWith(prefix));
}

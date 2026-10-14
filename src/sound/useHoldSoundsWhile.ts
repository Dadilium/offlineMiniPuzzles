import { useEffect } from 'react';
import { holdSoundsForAd } from './soundEngine';

/** Keeps sound effects silent for as long as `active` is true (a full-screen ad is on screen). */
export function useHoldSoundsWhile(active: boolean): void {
  useEffect(() => (active ? holdSoundsForAd() : undefined), [active]);
}

import { useCallback, useEffect, useRef } from 'react';
import { useRewardedAd } from 'react-native-google-mobile-ads';
import { adUnitIds } from '../config/ads';
import { posthog } from '../config/posthog';
import { useHoldSoundsWhile } from '../sound/useHoldSoundsWhile';

/** Analytics label for what the reward unlocks. */
export type RewardedPlacement = 'skip' | 'hint' | 'continue';

export interface UseRewardedActionResult {
  /** Shows the rewarded ad if one is loaded; does nothing (caller should
   * fall back to a toast or a loading state) if it isn't ready yet. */
  request: () => void;
  isAdReady: boolean;
}

/** Gates an action behind the shared `rewarded` ad unit. `onGranted` fires
 * exactly once per ad, only when the reward is actually earned -- closing
 * the ad early grants nothing. Reloads automatically after every close so
 * the next request has an ad ready. */
export function useRewardedAction(placement: RewardedPlacement, onGranted: () => void): UseRewardedActionResult {
  const { isLoaded, isOpened, isEarnedReward, isClosed, load, show } = useRewardedAd(adUnitIds.rewarded);
  useHoldSoundsWhile(isOpened && !isClosed);
  const grantedRef = useRef(false);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (isEarnedReward && !grantedRef.current) {
      grantedRef.current = true;
      posthog?.capture('ad_rewarded_completed', { placement });
      onGranted();
    }
  }, [isEarnedReward, onGranted, placement]);

  useEffect(() => {
    if (isClosed) {
      grantedRef.current = false;
      load();
    }
  }, [isClosed, load]);

  const request = useCallback(() => {
    if (!isLoaded) return;
    posthog?.capture('ad_rewarded_shown', { placement });
    show();
  }, [isLoaded, show, placement]);

  return { request, isAdReady: isLoaded };
}

import { useRewardedAction } from './useRewardedAction';

interface UseRewardedHintResult {
  /** Shows the rewarded ad if one is loaded; does nothing (caller should
   * fall back to a toast) if it isn't ready yet. */
  requestHintAd: () => void;
  isAdReady: boolean;
}

/** Gates an extra hint behind a rewarded ad -- see useRewardedAction. Shares
 * the single `rewarded` ad unit since there's no hint-specific one. */
export function useRewardedHint(onHintGranted: () => void): UseRewardedHintResult {
  const { request, isAdReady } = useRewardedAction('hint', onHintGranted);
  return { requestHintAd: request, isAdReady };
}

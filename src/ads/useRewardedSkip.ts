import { useRewardedAction } from './useRewardedAction';

interface UseRewardedSkipResult {
  /** Shows the rewarded ad if one is loaded; does nothing (caller should
   * fall back to a toast) if it isn't ready yet. */
  requestSkip: () => void;
  isAdReady: boolean;
}

/** Gates a "Skip Level" action behind a rewarded ad -- see useRewardedAction. */
export function useRewardedSkip(onSkipGranted: () => void): UseRewardedSkipResult {
  const { request, isAdReady } = useRewardedAction('skip', onSkipGranted);
  return { requestSkip: request, isAdReady };
}

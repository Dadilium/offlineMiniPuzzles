import * as Updates from 'expo-updates';

/**
 * Failures that just mean "no usable network right now" -- the next launch
 * retries on its own, so reporting them only buries real update bugs in
 * Sentry. `ERR_UPDATES_CHECK: undefined reason` is what expo-updates throws
 * when the request dies without a server response (seen alongside the
 * offline error in the same session).
 */
const TRANSIENT_UPDATE_ERROR = /offline|network|timed out|NSURLErrorDomain|ERR_UPDATES_CHECK: undefined reason/i;

export function isTransientUpdateError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return TRANSIENT_UPDATE_ERROR.test(message);
}

/**
 * Silently checks for and downloads an OTA update in the background. Never
 * blocks startup and never reloads -- a fetched update only takes effect the
 * next time the app is cold-started naturally, so an in-progress puzzle is
 * never interrupted by a forced reload.
 */
export async function checkForUpdates(onError: (error: unknown) => void): Promise<void> {
  if (__DEV__ || !Updates.isEnabled) {
    console.log(`[ota] skipped -- __DEV__=${__DEV__} isEnabled=${Updates.isEnabled}`);
    return;
  }

  try {
    console.log('[ota] checking for update...');
    const result = await Updates.checkForUpdateAsync();
    if (result.isAvailable) {
      console.log('[ota] update available, fetching...');
      await Updates.fetchUpdateAsync();
      console.log('[ota] fetch complete, will apply on next cold start');
    } else {
      console.log('[ota] no update available');
    }
  } catch (error) {
    console.log('[ota] check/fetch failed', error);
    if (!isTransientUpdateError(error)) onError(error);
  }
}

import { useCallback, useEffect, useMemo, useRef } from 'react';
import { useNavigation, type ParamListBase } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { interstitialScheduleFor, type GameId } from '../config/ads';
import type { InterstitialSchedule } from './interstitialRules';
import { useInterstitials } from './InterstitialProvider';

const STORAGE_KEY_PREFIX = '@signal-arcade/ads/interstitial-state/';

/** Pause after the screen transition ends before presenting, so the win
 * overlay teardown and first layout of the new level have settled too. */
const PRESENT_SETTLE_MS = 250;
/** Upper bound on waiting for `transitionEnd` -- a level change inside the
 * same screen has no transition to wait for. Comfortably longer than the
 * native-stack push/replace animation (~350ms). */
const TRANSITION_FALLBACK_MS = 900;

/**
 * Counts level completions against `interstitialScheduleFor(gameId)`. A win
 * only *decides* the ad -- when due it's recorded as owed (persisted), and
 * shown at the start of the next level by `useInterstitialAtLevelStart`, so
 * it never covers the win celebration and closing the app in between only
 * defers it.
 *
 * Call `notifyLevelCompleted` once per first clear only -- never on skip
 * (Skip Level already costs a rewarded ad) or on replays. Pass
 * `{ forceDue: true }` to make it due regardless of the count-based
 * schedule (e.g. Matching Numbers when a level took unusually long).
 * `notifyLevelCompleted` has a stable identity.
 */
export function useInterstitialOnComplete(gameId: GameId) {
  const { recordTrigger } = useInterstitials();
  const schedule = useMemo(() => interstitialScheduleFor(gameId), [gameId]);
  const notifyLevelCompleted = useCallback(
    (opts?: { forceDue?: boolean }) => {
      recordTrigger(STORAGE_KEY_PREFIX + gameId, schedule, { game_id: gameId, trigger: 'level_complete' }, opts);
    },
    [recordTrigger, schedule, gameId]
  );
  return { notifyLevelCompleted };
}

/**
 * Shows any owed interstitial when a level starts -- the natural break
 * between levels. Owed ads are app-wide, so one earned in another game (or
 * in a session that ended before the next level) shows here too. Pass a key
 * that changes per level (e.g. the level index).
 *
 * Waits for the screen's own transition to finish first: the next level
 * arrives via `navigation.replace`, and presenting a full-screen ad while
 * that native-stack animation is still running leaves iOS with an ad it
 * can't dismiss (dead close button / frozen ad until the app is killed).
 */
export function useInterstitialAtLevelStart(levelKey: string | number | null) {
  const { presentOwed } = useInterstitials();
  const navigation = useNavigation<NativeStackNavigationProp<ParamListBase>>();
  // Tracked from mount, not per level: async-generated levels (Kings,
  // Arrows) can become ready after the transition has already ended.
  const transitionDone = useRef(false);
  const waiters = useRef(new Set<() => void>());

  useEffect(
    () =>
      navigation.addListener('transitionEnd', (e) => {
        if (e.data.closing) return;
        transitionDone.current = true;
        waiters.current.forEach((wake) => wake());
        waiters.current.clear();
      }),
    [navigation]
  );

  useEffect(() => {
    if (levelKey === null) return undefined;
    let cancelled = false;
    let settleTimer: ReturnType<typeof setTimeout> | undefined;

    const present = () => {
      if (cancelled) return;
      cancelled = true;
      clearTimeout(fallbackTimer);
      waiters.current.delete(scheduleSettled);
      if (navigation.isFocused()) presentOwed();
    };
    const scheduleSettled = () => {
      settleTimer = setTimeout(present, PRESENT_SETTLE_MS);
    };
    const fallbackTimer = setTimeout(present, TRANSITION_FALLBACK_MS);

    if (transitionDone.current) scheduleSettled();
    else waiters.current.add(scheduleSettled);

    return () => {
      cancelled = true;
      clearTimeout(fallbackTimer);
      clearTimeout(settleTimer);
      waiters.current.delete(scheduleSettled);
    };
  }, [levelKey, presentOwed, navigation]);
}

/** Same cadence idea as useInterstitialOnComplete, but for an in-level
 * action (e.g. Matching Numbers' Add Numbers assist, shown every other
 * press). The player chose to pause play here, so a due ad shows right away
 * rather than waiting for the next level. `actionKey` namespaces the
 * counter so it never shares state with level completions. */
export function useInterstitialOnAction(gameId: GameId, actionKey: string, schedule: InterstitialSchedule) {
  const { recordTrigger, presentOwed } = useInterstitials();
  const notifyAction = useCallback(() => {
    recordTrigger(`${STORAGE_KEY_PREFIX}${gameId}:${actionKey}`, schedule, { game_id: gameId, trigger: actionKey }).then(presentOwed);
  }, [recordTrigger, presentOwed, gameId, actionKey, schedule]);
  return { notifyAction };
}

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { InteractionManager, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useTranslation } from 'react-i18next';
import GameActionButton from '../../../components/GameActionButton';
import GameScreenLayout from '../../../components/GameScreenLayout';
import IconButton from '../../../components/IconButton';
import ResetLevelButton from '../../../components/ResetLevelButton';
import { useToast } from '../../../components/Toast';
import WinOverlay from '../../../components/WinOverlay';
import { useTheme } from '../../../theme/ThemeProvider';
import { posthog } from '../../../config/posthog';
import { useHintGate } from '../../../ads/useHintGate';
import { useInterstitialAtLevelStart, useInterstitialOnComplete } from '../../../ads/useInterstitialOnComplete';
import { useLatestRef } from '../../../utils/useLatestRef';
import { useRewardedSkip } from '../../../ads/useRewardedSkip';
import DailyLoading from '../../../daily/DailyLoading';
import { useExitToOrigin } from '../../../daily/navigation';
import { useDailySession } from '../../../daily/useDailySession';
import ShikakuGrid from '../components/ShikakuGrid';
import { computeConflicts, computeWin } from '../engine';
import type { ShikakuStackParamList } from '../navigation';
import { useShikakuDailyProgress, useShikakuProgress } from '../state/useShikakuProgress';
import type { RectBounds, ShikakuPlayerState } from '../types';

type Props = NativeStackScreenProps<ShikakuStackParamList, 'ShikakuGame'>;

const EMPTY_PLACED: ShikakuPlayerState = [];
const EMPTY_HINTED = new Set<number>();
const EMPTY_CONFLICTS = new Set<number>();

export default function GameScreen({ route, navigation }: Props) {
  // In daily mode `levelIndex` is the day number and everything reads/writes the daily store.
  const { levelIndex, daily } = route.params;
  const exitToOrigin = useExitToOrigin(daily, 'ShikakuHub');
  const { colors } = useTheme();
  const confettiPalette = useMemo(
    () => [colors.success, colors.signalBlue, colors.warn, colors.purple, colors.cyan, colors.gold],
    [colors]
  );
  const regularProgress = useShikakuProgress();
  const dailyProgress = useShikakuDailyProgress();
  const {
    levelFor,
    ensureLevel,
    placedByLevel,
    hintedClueIndicesByLevel,
    commitRectAt,
    tapCellAt,
    giveHint,
    resetLevel,
    markLevelComplete,
    markLevelSkipped,
    levelsCompleted,
    difficulty,
  } = daily ? dailyProgress : regularProgress;
  const { showToast } = useToast();
  const { t } = useTranslation('shikaku');
  const { t: tc } = useTranslation('common');

  // Levels are generated on demand, not bundled -- ensureLevel triggers that
  // generation (and persists the result) as a side effect, never during
  // render. The next level is prefetched the moment this one opens, same
  // pattern as every other game here.
  useEffect(() => {
    ensureLevel(levelIndex);
    // Not on a daily: "next" would be tomorrow's board, and nothing leads to it.
    if (!daily) InteractionManager.runAfterInteractions(() => ensureLevel(levelIndex + 1));
  }, [levelIndex, ensureLevel, daily]);

  const level = levelFor(levelIndex);
  const placed = level ? (placedByLevel[levelIndex] ?? EMPTY_PLACED) : EMPTY_PLACED;
  const hintedClueIndices = hintedClueIndicesByLevel[levelIndex] ?? EMPTY_HINTED;

  const conflicts = useMemo(() => (level ? computeConflicts(level, placed) : EMPTY_CONFLICTS), [level, placed]);
  const win = useMemo(() => (level ? computeWin(level, placed) : false), [level, placed]);

  const session = useDailySession({ gameId: 'shikaku', dayNumber: daily ? levelIndex : null, ready: !!level, won: win });

  const [celebrate, setCelebrate] = useState(false);
  const [revealWin, setRevealWin] = useState(false);
  const [showConfetti, setShowConfetti] = useState(false);

  // Guards the win effect below against re-firing: `markLevelComplete`
  // updates `levelsCompleted`, which the progress hook rebuilds as a brand
  // new Set every render -- if that Set were a dependency, the effect would
  // re-run right after triggering, see `win && !levelsCompleted.has(...)`
  // flip to false, and its cleanup would cancel the reveal/confetti timers
  // before they ever fired. A ref keyed on levelIndex sidesteps that.
  const celebratedForLevel = useRef<number | null>(null);
  const confettiTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  function clearConfettiTimer() {
    if (confettiTimerRef.current) {
      clearTimeout(confettiTimerRef.current);
      confettiTimerRef.current = null;
    }
  }

  function resetCelebration() {
    clearConfettiTimer();
    setCelebrate(false);
    setRevealWin(false);
    setShowConfetti(false);
    celebratedForLevel.current = null;
  }

  useEffect(() => clearConfettiTimer, []);

  const { notifyLevelCompleted } = useInterstitialOnComplete('shikaku');
  // An ad owed from an earlier win shows here, between levels -- never over
  // the celebration, and never at the start of a daily (its first solve still
  // counts toward the schedule; the ad waits for the next regular level).
  useInterstitialAtLevelStart(level && !daily ? levelIndex : null);
  // Replays of an already-cleared level never count toward the interstitial
  // schedule -- read at win time, before `markLevelComplete` adds it.
  const levelsCompletedRef = useLatestRef(levelsCompleted);
  const firstClearRef = useRef(false);

  // Boards persist forever, so reopening an already-completed level would
  // otherwise land straight on the solved board with the win popup showing.
  // Auto-restart it once per mount so there's always a fresh board to play.
  const restartedForLevel = useRef<number | null>(null);
  useEffect(() => {
    if (!level) return;
    if (restartedForLevel.current === levelIndex) return;
    restartedForLevel.current = levelIndex;
    if (levelsCompleted.has(levelIndex)) {
      resetCelebration();
      resetLevel(levelIndex);
    }
  }, [levelIndex, level, levelsCompleted, resetLevel]);

  // On solve: play the diagonal-wave bounce across the whole board first,
  // then reveal the win overlay/confetti only once `ShikakuGrid` reports the
  // wave has actually finished animating (`handleCelebrationDone`) -- not a
  // guessed duration, so the popup can never cut the celebration off.
  useEffect(() => {
    if (!level) return;
    if (!win) return;
    if (celebratedForLevel.current === levelIndex) return;
    celebratedForLevel.current = levelIndex;
    firstClearRef.current = !levelsCompletedRef.current.has(levelIndex);

    markLevelComplete(levelIndex);
    if (daily) session.recordWin();
    else posthog?.capture('puzzle_level_completed', { game_id: 'shikaku', level_index: levelIndex + 1 });
    setCelebrate(true);
  }, [win, level, levelIndex, markLevelComplete, daily, session.recordWin]);

  function handleCelebrationDone() {
    setRevealWin(true);
    setShowConfetti(true);
    if (firstClearRef.current) notifyLevelCompleted();
    clearConfettiTimer();
    confettiTimerRef.current = setTimeout(() => setShowConfetti(false), 1300);
  }

  function onCommitRect(candidate: RectBounds) {
    commitRectAt(levelIndex, candidate);
  }

  function onTapCell(r: number, c: number) {
    tapCellAt(levelIndex, r, c);
  }

  function onResetPress() {
    resetCelebration();
    resetLevel(levelIndex);
  }

  function attemptHint(): boolean {
    const gaveHint = giveHint(levelIndex);
    if (gaveHint) {
      session.noteHint();
      posthog?.capture('puzzle_hint_requested', { game_id: 'shikaku', level_index: levelIndex + 1, daily: !!daily });
    } else showToast(t('game.hintFailToast'));
    return gaveHint;
  }

  const { hintCount, onHintPress } = useHintGate(attemptHint, () => showToast(tc('actions.hintAdNotReady')));

  function replayTutorial() {
    navigation.navigate('ShikakuTutorial', { tutorialKey: 'all', pendingLevelIndex: levelIndex, pendingDaily: daily });
  }

  function nextLevel() {
    navigation.replace('ShikakuGame', { levelIndex: levelIndex + 1 });
  }

  const { requestSkip, isAdReady: isSkipAdReady } = useRewardedSkip(() => {
    markLevelSkipped(levelIndex);
    posthog?.capture('puzzle_level_skipped', { game_id: 'shikaku', level_index: levelIndex + 1 });
    ensureLevel(levelIndex + 1);
    nextLevel();
  });

  function onSkipPress() {
    if (win) return;
    if (!isSkipAdReady) {
      showToast(tc('actions.skipAdNotReady'));
      return;
    }
    requestSkip();
  }

  if (!level) {
    return daily ? <DailyLoading accentColor={colors.signalRed} onBack={exitToOrigin} /> : <SafeAreaView style={{ flex: 1, backgroundColor: colors.bgDeep }} />;
  }

  return (
    <GameScreenLayout
      onBack={exitToOrigin}
      backAccessibilityLabel={tc('actions.backToHub')}
      title={session.title ?? level.title ?? t('game.levelTitle', { number: levelIndex + 1 })}
      headerRight={
        <>
          <IconButton name="help" onPress={replayTutorial} accessibilityLabel={tc('actions.replayTutorial')} />
          <ResetLevelButton onReset={onResetPress} />
        </>
      }
      controls={
        <View style={{ flexDirection: 'row', gap: 20, justifyContent: 'center' }}>
          <GameActionButton.Hint onPress={onHintPress} accentColor={colors.signalRed} hintCount={hintCount} />
          {!revealWin && !daily && <GameActionButton.Skip onPress={onSkipPress} accentColor={colors.signalRed} />}
        </View>
      }
      winOverlay={
        <WinOverlay
          visible={revealWin}
          badge="👑"
          showConfetti={showConfetti}
          confettiPalette={confettiPalette}
          title={daily ? tc('daily.winTitle') : t('game.winTitle')}
          subtitle={daily ? session.winSubtitle : t('game.winSubtitle')}
          nextLabel={daily ? tc('daily.share') : tc('actions.nextLevel')}
          onNext={daily ? session.share : nextLevel}
          secondaryLabel={daily ? tc('daily.done') : undefined}
          onSecondary={exitToOrigin}
          unlockedTier={!daily && difficulty.hasNewUnlock ? difficulty.unlockedTier : null}
          onUnlockSeen={difficulty.markUnlockSeen}
        />
      }
    >
      <ShikakuGrid
        level={level}
        placed={placed}
        conflicts={conflicts}
        hintedClueIndices={hintedClueIndices}
        celebrate={celebrate}
        onCelebrationDone={handleCelebrationDone}
        onCommitRect={onCommitRect}
        onTapCell={onTapCell}
      />
    </GameScreenLayout>
  );
}

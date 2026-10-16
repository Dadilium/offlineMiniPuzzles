import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { InteractionManager, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import * as Haptics from 'expo-haptics';
import { useTranslation } from 'react-i18next';
import GameActionButton from '../../../components/GameActionButton';
import GameScreenLayout from '../../../components/GameScreenLayout';
import IconButton from '../../../components/IconButton';
import ResetLevelButton from '../../../components/ResetLevelButton';
import { useToast } from '../../../components/Toast';
import WinOverlay from '../../../components/WinOverlay';
import { posthog } from '../../../config/posthog';
import { useHintGate } from '../../../ads/useHintGate';
import { useInterstitialAtLevelStart, useInterstitialOnComplete } from '../../../ads/useInterstitialOnComplete';
import { useRewardedSkip } from '../../../ads/useRewardedSkip';
import DailyLoading from '../../../daily/DailyLoading';
import { useExitToOrigin } from '../../../daily/navigation';
import { useDailySession } from '../../../daily/useDailySession';
import { playSound } from '../../../sound/soundEngine';
import { useHintWallet } from '../../../state/hintWallet';
import { useTheme } from '../../../theme/ThemeProvider';
import { useLatestRef } from '../../../utils/useLatestRef';
import BonusWordsSheet from '../components/BonusWordsSheet';
import WordWheelBoard from '../components/WordWheelBoard';
import { BONUS_WORDS_PER_HINT, bonusProgress, isLevelComplete, type SubmitOutcome, type WordWheelPlayerState } from '../engine';
import { flightDuration } from '../flight';
import { wordBankFor } from '../generation';
import type { WordWheelStackParamList } from '../navigation';
import { useWordWheelDailyProgress, useWordWheelProgress } from '../state/useWordWheelProgress';

type Props = NativeStackScreenProps<WordWheelStackParamList, 'WordWheelGame'>;

/** Breathing room between the last letter landing and the win wave. */
const CELEBRATION_PAUSE_MS = 150;

export default function GameScreen({ route, navigation }: Props) {
  // In daily mode `levelIndex` is the day number and everything reads/writes the daily store.
  const { levelIndex, daily } = route.params;
  const exitToOrigin = useExitToOrigin(daily, 'WordWheelHub');
  const { colors } = useTheme();
  const accent = colors.success;
  const confettiPalette = useMemo(
    () => [colors.success, colors.gold, colors.signalBlue, colors.teal, colors.warn, colors.cyan],
    [colors]
  );
  const regularProgress = useWordWheelProgress();
  const dailyProgress = useWordWheelDailyProgress();
  const progress = daily ? dailyProgress : regularProgress;
  const { levelFor, ensureLevel, playerStateFor, savePlayerState, giveHint, shuffle, resetLevel, markLevelComplete, markLevelSkipped, levelsCompleted, difficulty } =
    progress;
  // Bonus credit is lifetime and shared by levels and dailies, so it always
  // lives in the regular store.
  const { creditBonusWord, lifetimeBonus } = regularProgress;
  const { grantHint } = useHintWallet();
  const { showToast } = useToast();
  const { t } = useTranslation('word-wheel');
  const { t: tc } = useTranslation('common');

  // Levels are generated on demand and persisted; prefetch the next one as
  // soon as this one opens (not on a daily -- "next" would be tomorrow's).
  useEffect(() => {
    ensureLevel(levelIndex);
    if (!daily) InteractionManager.runAfterInteractions(() => ensureLevel(levelIndex + 1));
  }, [levelIndex, ensureLevel, daily]);

  const level = levelFor(levelIndex);
  const board = playerStateFor(levelIndex);
  const validWords = useMemo(() => (level ? wordBankFor(level.language).valid : null), [level]);
  const win = level && board ? isLevelComplete(board, level) : false;

  const session = useDailySession({ gameId: 'word-wheel', dayNumber: daily ? levelIndex : null, ready: !!level, won: win });

  const [celebrate, setCelebrate] = useState(false);
  const [revealWin, setRevealWin] = useState(false);
  const [showConfetti, setShowConfetti] = useState(false);
  const [bonusOpen, setBonusOpen] = useState(false);

  const celebratedForLevel = useRef<number | null>(null);
  const timers = useRef<Array<ReturnType<typeof setTimeout>>>([]);
  const clearTimers = useCallback(() => {
    timers.current.forEach(clearTimeout);
    timers.current = [];
  }, []);
  useEffect(() => clearTimers, [clearTimers]);

  const resetCelebration = useCallback(() => {
    clearTimers();
    setCelebrate(false);
    setRevealWin(false);
    setShowConfetti(false);
    celebratedForLevel.current = null;
  }, [clearTimers]);

  const { notifyLevelCompleted } = useInterstitialOnComplete('word-wheel');
  // An ad owed from an earlier win shows here, between levels -- never over
  // the celebration, and never at the start of a daily.
  useInterstitialAtLevelStart(level && !daily ? levelIndex : null);
  // Replays of an already-cleared level never count toward the interstitial
  // schedule -- read at win time, before `markLevelComplete` adds it.
  const levelsCompletedRef = useLatestRef(levelsCompleted);
  const firstClearRef = useRef(false);

  // Boards persist, so reopening a completed level would land on the solved
  // grid with the win popup up. Restart it once per mount instead.
  const restartedForLevel = useRef<number | null>(null);
  useEffect(() => {
    if (!level) return;
    if (restartedForLevel.current === levelIndex) return;
    restartedForLevel.current = levelIndex;
    if (levelsCompleted.has(levelIndex)) {
      resetCelebration();
      resetLevel(levelIndex);
    }
  }, [levelIndex, level, levelsCompleted, resetLevel, resetCelebration]);

  // On solve: let the last word's letters land, play the grid's win wave,
  // then reveal the overlay once the grid reports the wave finished.
  useEffect(() => {
    if (!level || !win) return;
    if (celebratedForLevel.current === levelIndex) return;
    celebratedForLevel.current = levelIndex;
    firstClearRef.current = !levelsCompletedRef.current.has(levelIndex);

    markLevelComplete(levelIndex);
    if (daily) session.recordWin();
    else posthog?.capture('puzzle_level_completed', { game_id: 'word-wheel', level_index: levelIndex + 1 });
    timers.current.push(setTimeout(() => setCelebrate(true), flightDuration(level.letters.length) + CELEBRATION_PAUSE_MS));
  }, [win, level, levelIndex, markLevelComplete, daily, session.recordWin, levelsCompletedRef]);

  function handleCelebrationDone() {
    setRevealWin(true);
    setShowConfetti(true);
    playSound('win');
    if (firstClearRef.current) notifyLevelCompleted();
    timers.current.push(setTimeout(() => setShowConfetti(false), 1300));
  }

  function handleSubmitted(next: WordWheelPlayerState, outcome: SubmitOutcome) {
    if (outcome.kind !== 'bonus') {
      savePlayerState(levelIndex, next);
      return;
    }
    const { counted, hintsEarned } = creditBonusWord(daily ? `daily:${levelIndex}` : String(levelIndex), outcome.word);
    // A word an earlier play already counted is kept, but flagged, so the
    // bonus sheet can say why it didn't move the counter.
    savePlayerState(levelIndex, counted ? next : { ...next, repeatBonus: [...next.repeatBonus, outcome.word] });
    for (let i = 0; i < hintsEarned; i++) grantHint();
    if (hintsEarned > 0) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      showToast(t('game.hintEarned'));
    }
  }

  function onResetPress() {
    resetCelebration();
    resetLevel(levelIndex);
  }

  function replayTutorial() {
    navigation.navigate('WordWheelTutorial', { tutorialKey: 'all', pendingLevelIndex: levelIndex, pendingDaily: daily });
  }

  function nextLevel() {
    navigation.replace('WordWheelGame', { levelIndex: levelIndex + 1 });
  }

  const { requestSkip, isAdReady: isSkipAdReady } = useRewardedSkip(() => {
    markLevelSkipped(levelIndex);
    posthog?.capture('puzzle_level_skipped', { game_id: 'word-wheel', level_index: levelIndex + 1 });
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

  function attemptHint(): boolean {
    const result = giveHint(levelIndex);
    if (!result) return false;
    playSound('place');
    session.noteHint();
    posthog?.capture('puzzle_hint_requested', { game_id: 'word-wheel', level_index: levelIndex + 1, daily: !!daily });
    return true;
  }

  const { hintCount, onHintPress } = useHintGate(attemptHint, () => showToast(tc('actions.hintAdNotReady')));

  function onShufflePress() {
    void Haptics.selectionAsync();
    shuffle(levelIndex);
  }

  if (!level || !board || !validWords) {
    return daily ? (
      <DailyLoading accentColor={accent} onBack={exitToOrigin} />
    ) : (
      <SafeAreaView style={{ flex: 1, backgroundColor: colors.bgDeep }} />
    );
  }

  const towardNextHint = bonusProgress(lifetimeBonus);

  return (
    <GameScreenLayout
      onBack={exitToOrigin}
      backAccessibilityLabel={tc('actions.backToHub')}
      title={session.title ?? t('game.levelTitle', { number: levelIndex + 1 })}
      headerRight={
        <>
          <IconButton name="help" onPress={replayTutorial} accessibilityLabel={tc('actions.replayTutorial')} />
          <ResetLevelButton onReset={onResetPress} />
        </>
      }
      controls={
        <View style={styles.controls}>
          <GameActionButton
            icon="shuffle"
            caption={t('game.shuffle')}
            accessibilityLabel={t('game.shuffleLabel')}
            onPress={onShufflePress}
            accentColor={accent}
            disabled={win}
          />
          <GameActionButton.Hint onPress={onHintPress} accentColor={accent} hintCount={hintCount} disabled={win} />
          <GameActionButton
            icon="book"
            caption={t('game.bonus')}
            accessibilityLabel={t('game.bonusLabel', { progress: towardNextHint, goal: BONUS_WORDS_PER_HINT })}
            badge={towardNextHint}
            onPress={() => setBonusOpen(true)}
            accentColor={accent}
          />
          {/* Kept mounted (hidden) on dailies and after the win so the row never reflows. */}
          <GameActionButton.Skip onPress={onSkipPress} accentColor={accent} hidden={!!daily || revealWin} />
        </View>
      }
      winOverlay={
        <WinOverlay
          visible={revealWin}
          badge="🔤"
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
      <WordWheelBoard
        level={level}
        state={board}
        validWords={validWords}
        accent={accent}
        onSubmitted={handleSubmitted}
        disabled={win}
        celebrate={celebrate}
        onCelebrationDone={handleCelebrationDone}
      />
      <BonusWordsSheet
        visible={bonusOpen}
        words={board.bonus}
        repeatWords={board.repeatBonus}
        progress={towardNextHint}
        lifetimeTotal={lifetimeBonus}
        accent={accent}
        onClose={() => setBonusOpen(false)}
      />
    </GameScreenLayout>
  );
}

const styles = StyleSheet.create({
  controls: { flexDirection: 'row', justifyContent: 'center', gap: 14 },
});

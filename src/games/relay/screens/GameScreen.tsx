import React, { useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useTranslation } from 'react-i18next';
import GameActionButton from '../../../components/GameActionButton';
import GameScreenLayout from '../../../components/GameScreenLayout';
import IconButton from '../../../components/IconButton';
import ResetLevelButton from '../../../components/ResetLevelButton';
import { useToast } from '../../../components/Toast';
import WinOverlay from '../../../components/WinOverlay';
import { posthog } from '../../../config/posthog';
import { useHintGate } from '../../../ads/useHintGate';
import { playSound } from '../../../sound/soundEngine';
import type { SoundId } from '../../../sound/soundCatalog';
import { useTheme } from '../../../theme/ThemeProvider';
import BudgetChip from '../components/BudgetChip';
import KindChip from '../components/KindChip';
import RelayGrid, { RECEIVER_SETTLE_MS } from '../components/RelayGrid';
import { computeColorConnectivity, computeJammed, isFixed, isTerrain } from '../engine';
import { levels } from '../levels';
import { enterLevel, type RelayStackParamList } from '../navigation';
import { useRelayProgress } from '../state/useRelayProgress';
import type { ConnectivityResult, RelayKind, SignalColor } from '../types';

const RELAY_KINDS: RelayKind[] = ['circle', 'beam'];

const RELAY_OUTCOME_SOUND: Record<ReturnType<ReturnType<typeof useRelayProgress>['toggleRelay']>, SoundId> = {
  placed: 'place',
  removed: 'tap',
  'budget-full': 'error',
  locked: 'error',
};

type Props = NativeStackScreenProps<RelayStackParamList, 'RelayGame'>;

export default function GameScreen({ route, navigation }: Props) {
  const { colors } = useTheme();
  const { levelIndex } = route.params;
  const level = levels[levelIndex];
  const { relaysByLevel, toggleRelay, giveHint, resetLevel, markLevelComplete, markLevelSkipped, levelsCompleted, tutorialsSeen } =
    useRelayProgress();
  const { showToast } = useToast();
  const { t } = useTranslation('relay');
  const { t: tc } = useTranslation('common');
  const relays = relaysByLevel[levelIndex] ?? [];

  const colorList = Object.keys(level.budgets) as SignalColor[];
  const isMulti = level.sources.length > 1;
  const [selectedColor, setSelectedColor] = useState<SignalColor>(colorList[0]);
  const activeColor = colorList.includes(selectedColor) ? selectedColor : colorList[0];

  // Beam is strictly weaker than circle with no mirrors to bend off, so the
  // kind choice is only ever meaningful -- and only ever shown -- on levels
  // that have some.
  const hasMirrors = (level.mirrors ?? []).length > 0;
  const [selectedKind, setSelectedKind] = useState<RelayKind>('circle');

  const jammed = useMemo(() => computeJammed(level, relays), [level, relays]);
  const results = useMemo(() => {
    const out: Partial<Record<SignalColor, ConnectivityResult>> = {};
    level.sources.forEach((s) => {
      out[s.color] = computeColorConnectivity(s.color, level, relays, jammed);
    });
    return out;
  }, [level, relays, jammed]);

  const allReached = level.sources.every((s) => results[s.color]?.receiverReached);

  useEffect(() => {
    if (allReached && !levelsCompleted.has(levelIndex)) {
      markLevelComplete(levelIndex);
      posthog?.capture('puzzle_level_completed', { game_id: 'relay', level_index: levelIndex + 1 });
    }
  }, [allReached, levelIndex, levelsCompleted, markLevelComplete]);

  // Delay the win overlay until every receiver's grow-in + bounce animation
  // (RelayGrid's RECEIVER_SETTLE_MS) has fully settled, plus a bit of extra
  // breathing room, before it pops up.
  const WIN_OVERLAY_EXTRA_DELAY_MS = 300;
  const [showWinOverlay, setShowWinOverlay] = useState(false);
  useEffect(() => {
    if (!allReached) {
      setShowWinOverlay(false);
      return;
    }
    const timer = setTimeout(() => setShowWinOverlay(true), RECEIVER_SETTLE_MS + WIN_OVERLAY_EXTRA_DELAY_MS);
    return () => clearTimeout(timer);
  }, [allReached]);

  // Relay placements persist forever, so reopening an already-completed level
  // would otherwise land straight on the solved board with the win popup
  // showing. Auto-restart it once per mount so there's always a fresh board.
  const restartedForLevel = useRef<number | null>(null);
  useEffect(() => {
    if (restartedForLevel.current === levelIndex) return;
    restartedForLevel.current = levelIndex;
    if (levelsCompleted.has(levelIndex)) resetLevel(levelIndex);
  }, [levelIndex, levelsCompleted, resetLevel]);

  function onCellPress(x: number, y: number) {
    if (isTerrain(x, y, level) || isFixed(x, y, level)) return;
    const color = isMulti ? activeColor : level.sources[0].color;
    const kind = hasMirrors ? selectedKind : 'circle';
    const budget = level.budgets[color] ?? 0;
    const outcome = toggleRelay(levelIndex, x, y, color, budget, kind);
    playSound(RELAY_OUTCOME_SOUND[outcome]);
    if (outcome === 'budget-full') showToast(t('game.budgetFullToast', { color: t(`game.colorNamesLower.${color}`) }));
    if (outcome === 'locked') showToast(t('game.hintLockedToast'));
  }

  function attemptHint(): boolean {
    const result = giveHint(levelIndex);
    if (result.outcome === 'placed') {
      posthog?.capture('puzzle_hint_requested', { game_id: 'relay', level_index: levelIndex + 1 });
      return true;
    }
    if (result.outcome === 'solved') showToast(t('game.hintSolvedToast'));
    if (result.outcome === 'budget-full' && result.color) {
      showToast(t('game.hintBudgetFullToast', { color: t(`game.colorNamesLower.${result.color}`) }));
    }
    return false;
  }

  const { hintCount, onHintPress } = useHintGate(attemptHint, () => showToast(tc('actions.hintAdNotReady')));

  function nextLevel() {
    if (levelIndex < levels.length - 1) {
      enterLevel(navigation, levelIndex + 1, tutorialsSeen, 'replace');
    } else {
      navigation.popTo('RelayHub');
    }
  }

  function onSkipPress() {
    if (allReached) return;
    markLevelSkipped(levelIndex);
    posthog?.capture('puzzle_level_skipped', { game_id: 'relay', level_index: levelIndex + 1 });
    nextLevel();
  }

  function replayTutorial() {
    navigation.navigate('RelayTutorial', { tutorialKey: 'all', pendingLevelIndex: levelIndex });
  }

  return (
    <GameScreenLayout
      onBack={() => navigation.popTo('RelayHub')}
      backAccessibilityLabel={tc('actions.backToHub')}
      eyebrow={t('game.levelEyebrow', { current: levelIndex + 1, total: levels.length })}
      title={level.title}
      headerRight={
        <>
          <IconButton name="help" onPress={replayTutorial} accessibilityLabel={tc('actions.replayTutorial')} />
          <ResetLevelButton onReset={() => resetLevel(levelIndex)} />
        </>
      }
      controls={
        <View style={{ flexDirection: 'row', gap: 20, justifyContent: 'center' }}>
          <GameActionButton.Hint onPress={onHintPress} accentColor={colors.signalBlue} hintCount={hintCount} />
          <GameActionButton.Skip onPress={onSkipPress} accentColor={colors.signalBlue} hidden={allReached} />
        </View>
      }
      winOverlay={
        <WinOverlay
          visible={showWinOverlay}
          badge="👑"
          title={t('game.winTitle')}
          subtitle={levelIndex < levels.length - 1 ? t('game.winSubtitleNext') : t('game.winSubtitleLast')}
          nextLabel={levelIndex < levels.length - 1 ? tc('actions.nextLevel') : tc('actions.backToHub')}
          onNext={nextLevel}
        />
      }
    >
      <View style={styles.pickers}>
        {isMulti && (
          <View style={styles.chipsRow}>
            {colorList.map((color) => (
              <BudgetChip
                key={color}
                color={color}
                used={relays.filter((r) => r.color === color).length}
                budget={level.budgets[color] ?? 0}
                active={activeColor === color}
                selectable
                onPress={() => setSelectedColor(color)}
              />
            ))}
          </View>
        )}

        {hasMirrors && (
          <View style={styles.chipsRow}>
            {RELAY_KINDS.map((kind) => (
              <KindChip key={kind} kind={kind} active={selectedKind === kind} onPress={() => setSelectedKind(kind)} />
            ))}
          </View>
        )}
      </View>

      <RelayGrid level={level} relays={relays} jammed={jammed} results={results} onCellPress={onCellPress} />
    </GameScreenLayout>
  );
}

const styles = StyleSheet.create({
  pickers: { width: '100%' },
  chipsRow: { flexDirection: 'row', gap: 8, flexWrap: 'wrap', justifyContent: 'center', marginBottom: 8 },
});

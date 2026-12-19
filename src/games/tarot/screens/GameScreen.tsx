import * as Haptics from 'expo-haptics';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { InteractionManager, Text, TouchableOpacity, View, useWindowDimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Animated, { FadeIn } from 'react-native-reanimated';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useTranslation } from 'react-i18next';
import GameScreenLayout from '../../../components/GameScreenLayout';
import IconButton from '../../../components/IconButton';
import LevelFailedOverlay from '../../../components/LevelFailedOverlay';
import { useToast } from '../../../components/Toast';
import WinOverlay from '../../../components/WinOverlay';
import { useInterstitialAtLevelStart, useInterstitialOnComplete } from '../../../ads/useInterstitialOnComplete';
import { posthog } from '../../../config/posthog';
import { translateDynamic } from '../../../i18n/dynamicKey';
import { playSound } from '../../../sound/soundEngine';
import { createThemedStyles } from '../../../theme/createThemedStyles';
import { useTheme } from '../../../theme/ThemeProvider';
import { fonts, radii } from '../../../theme/tokens';
import { useLatestRef } from '../../../utils/useLatestRef';
import { botLevelForTier, chooseBid, chooseCard, chooseDiscard } from '../bot';
import PlayingCard from '../components/PlayingCard';
import {
  applyBid,
  applyDiscard,
  applyPlay,
  cardId,
  discardError,
  humanWon,
  isForbiddenDiscard,
  isTrump,
  legalBids,
  legalPlays,
  maxTrumpsInDiscard,
  sameCard,
  scoreDeal,
  sortHand,
} from '../engine';
import type { TarotStackParamList } from '../navigation';
import { mulberry32 } from '../rng';
import { useTarotProgress } from '../state/useTarotProgress';
import type { Bid, Card, Play, Seat, TarotState } from '../types';

type Props = NativeStackScreenProps<TarotStackParamList, 'TarotGame'>;

const SEAT_KEYS = ['you', 'east', 'north', 'west'] as const;
const BOT_DELAY_MS = 650;
const TRICK_PAUSE_MS = 1100;
const CHIEN_PAUSE_MS = 2200;
const ALL_PASSED_PAUSE_MS = 1600;

/** Deterministic per decision, so a resumed deal plays the same way. */
function botRng(seed: number, state: TarotState): () => number {
  const step = state.bids.filter((b) => b !== null).length + state.tricks.length * 4 + state.currentTrick.length;
  return mulberry32((seed ^ Math.imul(step + 1, 2654435761)) >>> 0);
}

export default function GameScreen({ route, navigation }: Props) {
  const { levelIndex } = route.params;
  const { colors } = useTheme();
  const accent = colors.gold;
  const styles = useStyles();
  const { width: screenWidth } = useWindowDimensions();
  const { t } = useTranslation('tarot');
  const { t: tc } = useTranslation('common');
  const { showToast } = useToast();
  const confettiPalette = useMemo(() => [colors.gold, colors.signalRed, colors.success, colors.signalBlue, colors.purple], [colors]);
  const {
    levelFor,
    ensureLevel,
    dealByLevel,
    levelsCompleted,
    startDeal,
    updateDeal,
    redeal,
    finishDeal,
    resetLevel,
    difficulty,
  } = useTarotProgress();

  useEffect(() => {
    ensureLevel(levelIndex);
    InteractionManager.runAfterInteractions(() => ensureLevel(levelIndex + 1));
  }, [levelIndex, ensureLevel]);

  const level = levelFor(levelIndex);
  const deal = dealByLevel[levelIndex];
  const state = deal?.state;
  const botLevel = level ? botLevelForTier(level.tier) : 'easy';
  const seatName = (seat: Seat) => translateDynamic(t, `seats.${SEAT_KEYS[seat]}`);
  const bidName = (bid: Bid) => translateDynamic(t, `bids.${bid}`);

  // A finished level reopened from the list starts over with the same cards; an unfinished one resumes.
  const openedFor = useRef<number | null>(null);
  useEffect(() => {
    if (!level || openedFor.current === levelIndex) return;
    openedFor.current = levelIndex;
    if (levelsCompleted.has(levelIndex)) resetLevel(levelIndex);
    startDeal(levelIndex);
  }, [level, levelIndex, levelsCompleted, resetLevel, startDeal]);

  // Tricks the table has already swept away -- the newest finished trick
  // stays on the table for a moment before play goes on.
  const [collected, setCollected] = useState<number | null>(null);
  useEffect(() => {
    // First sight of a deal (or a fresh one after a replay): nothing to sweep.
    if (state && (collected === null || state.tricks.length < collected)) setCollected(state.tricks.length);
  }, [state, collected]);
  const tricksShown = Math.min(collected ?? Infinity, state?.tricks.length ?? 0);
  const trickPending = !!state && state.tricks.length > tricksShown;

  // The chien is shown face up after a Petite/Garde before anyone discards.
  const [chienSeenFor, setChienSeenFor] = useState<string | null>(null);
  const dealKey = `${levelIndex}:${deal?.redeals ?? 0}`;
  const chienSeen = chienSeenFor === dealKey;
  const [selected, setSelected] = useState<Card[]>([]);

  const { notifyLevelCompleted } = useInterstitialOnComplete('tarot');
  useInterstitialAtLevelStart(level ? levelIndex : null);
  const levelsCompletedRef = useLatestRef(levelsCompleted);
  const finishedFor = useRef<string | null>(null);
  const [showResult, setShowResult] = useState(false);
  const [showConfetti, setShowConfetti] = useState(false);

  // Drives the bots and the table's pauses: one step per state change.
  useEffect(() => {
    if (!state || !level) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const later = (ms: number, fn: () => void) => {
      timer = setTimeout(fn, ms);
    };

    if (trickPending) {
      later(TRICK_PAUSE_MS, () => setCollected(state.tricks.length));
    } else if (state.phase === 'all_passed') {
      showToast(t('game.allPassed'));
      later(ALL_PASSED_PAUSE_MS, () => {
        redeal(levelIndex);
        setSelected([]);
      });
    } else if (state.phase === 'bidding' && state.turn !== 0) {
      later(BOT_DELAY_MS, () => updateDeal(levelIndex, applyBid(state, chooseBid(state, botLevel, botRng(level.seed, state)))));
    } else if (state.phase === 'discard' && !chienSeen && state.taker !== 0) {
      later(CHIEN_PAUSE_MS, () => setChienSeenFor(dealKey));
    } else if (state.phase === 'discard' && chienSeen && state.taker !== 0) {
      later(BOT_DELAY_MS, () => updateDeal(levelIndex, applyDiscard(state, chooseDiscard(state))));
    } else if (state.phase === 'playing' && state.turn !== 0) {
      later(BOT_DELAY_MS, () => {
        const card = chooseCard(state, botLevel, botRng(level.seed, state));
        playSound('place');
        updateDeal(levelIndex, applyPlay(state, card));
      });
    } else if (state.phase === 'done' && finishedFor.current !== dealKey) {
      finishedFor.current = dealKey;
      const score = scoreDeal(state);
      const won = humanWon(score);
      const firstClear = !levelsCompletedRef.current.has(levelIndex);
      finishDeal(levelIndex, { won, score: score.seatScores[0] });
      posthog?.capture('puzzle_level_completed', { game_id: 'tarot', level_index: levelIndex + 1, won });
      if (firstClear) notifyLevelCompleted();
      setShowResult(true);
      if (won) {
        setShowConfetti(true);
        later(1300, () => setShowConfetti(false));
      }
    }
    return () => {
      if (timer) clearTimeout(timer);
    };
  }, [state, level, trickPending, chienSeen, dealKey, botLevel, levelIndex, updateDeal, redeal, finishDeal, notifyLevelCompleted, showToast, t]);

  if (!level || !state) return <SafeAreaView style={{ flex: 1, backgroundColor: colors.bgDeep }} />;

  const myHand = state.hands[0];
  const humanTaking = state.phase === 'discard' && state.taker === 0;
  // Until the chien has been shown, the taker's hand is drawn without it.
  const handCards = state.phase === 'discard' && !chienSeen ? myHand.filter((c) => !state.chien.some((x) => sameCard(x, c))) : myHand;
  const myTurnToPlay = state.phase === 'playing' && state.turn === 0 && !trickPending;
  const legal = myTurnToPlay ? legalPlays(state) : [];
  const trumpsSelected = selected.filter(isTrump).length;
  const canSelect = (card: Card) =>
    !isForbiddenDiscard(card) && (!isTrump(card) || trumpsSelected < maxTrumpsInDiscard(myHand) || selected.some((s) => sameCard(s, card)));

  function onCardPress(card: Card) {
    if (humanTaking && chienSeen) {
      setSelected((cur) => (cur.some((s) => sameCard(s, card)) ? cur.filter((s) => !sameCard(s, card)) : cur.length < 6 ? [...cur, card] : cur));
      void Haptics.selectionAsync();
      return;
    }
    if (!myTurnToPlay || !state) return;
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    playSound('place');
    updateDeal(levelIndex, applyPlay(state, card));
  }

  function confirmDiscard() {
    if (!state || discardError(state, selected)) return;
    playSound('match');
    updateDeal(levelIndex, applyDiscard(state, selected));
    setSelected([]);
  }

  function nextLevel() {
    navigation.replace('TarotGame', { levelIndex: levelIndex + 1 });
  }

  // --- Table ---------------------------------------------------------------
  const trickPlays: Play[] = trickPending ? state.tricks[tricksShown].plays : state.currentTrick;
  const trickWinnerSeat = trickPending ? state.tricks[tricksShown].winner : null;
  const tableSize = Math.min(screenWidth - 150, 230);
  const tableCardW = Math.round(Math.min(48, tableSize / 4.2));

  const statusText = (() => {
    if (state.phase === 'bidding') return state.turn === 0 ? t('game.yourBid') : t('game.thinking', { name: seatName(state.turn) });
    if (state.phase === 'discard') return state.taker === 0 ? t('game.chienTakenByYou') : t('game.chienTakenBy', { name: seatName(state.taker as Seat) });
    if (state.phase === 'playing') return state.turn === 0 && !trickPending ? t('game.yourTurn') : t('game.thinking', { name: seatName(state.turn) });
    return '';
  })();
  const contractLine =
    state.contract && state.taker !== null ? t('game.contract', { contract: bidName(state.contract), name: seatName(state.taker) }) : null;

  // --- Hand ------------------------------------------------------------------
  const perRow = handCards.length > 18 ? 8 : 9;
  const handW = Math.floor(Math.min(54, (screenWidth - 24 - (perRow - 1) * 3) / perRow));
  const sortedHand = sortHand(handCards);
  const rows: Card[][] = [];
  for (let i = 0; i < sortedHand.length; i += perRow) rows.push(sortedHand.slice(i, i + perRow));

  // --- Result ----------------------------------------------------------------
  const score = state.phase === 'done' ? scoreDeal(state) : null;
  const won = score ? humanWon(score) : false;
  const resultText = score
    ? [
        t(
          score.taker === 0
            ? score.takerWon
              ? 'game.resultMadeYou'
              : 'game.resultFailedYou'
            : score.takerWon
              ? 'game.resultMade'
              : 'game.resultFailed',
          {
            name: seatName(score.taker),
            contract: bidName(score.contract),
            points: score.takerPoints.toLocaleString(),
            oudlers: score.oudlers,
            needed: score.pointsNeeded,
          }
        ),
        t('game.yourScore', { score: `${score.seatScores[0] > 0 ? '+' : ''}${score.seatScores[0]}` }),
      ].join('\n')
    : '';

  function renderSeat(seat: Seat) {
    const active = state!.turn === seat && (state!.phase === 'bidding' || (state!.phase === 'playing' && !trickPending));
    const bid = state!.bids[seat];
    return (
      <View key={seat} style={[styles.seat, active && { borderColor: accent }]}>
        <Text style={styles.seatName} numberOfLines={1}>
          {seatName(seat)}
        </Text>
        {state!.taker === seat ? (
          <Text style={[styles.seatTag, { color: accent }]}>{t('game.takerBadge')}</Text>
        ) : state!.phase === 'bidding' && bid ? (
          <Text style={styles.seatTag}>{bidName(bid)}</Text>
        ) : null}
        {seat !== 0 && <Text style={styles.seatCount}>{t('game.cardsLeft', { count: state!.hands[seat].length })}</Text>}
      </View>
    );
  }

  const positionStyle = (seat: Seat) => {
    const half = tableCardW / 2;
    const h = tableCardW * 1.45;
    const c = tableSize / 2;
    switch (seat) {
      case 0:
        return { left: c - half, top: tableSize - h - 4 };
      case 1:
        return { left: tableSize - tableCardW - 6, top: c - h / 2 };
      case 2:
        return { left: c - half, top: 4 };
      case 3:
        return { left: 6, top: c - h / 2 };
    }
  };

  return (
    <GameScreenLayout
      onBack={() => navigation.goBack()}
      backAccessibilityLabel={tc('actions.backToHub')}
      eyebrow={contractLine ?? undefined}
      title={t('game.levelTitle', { number: levelIndex + 1 })}
      headerRight={
        <IconButton
          name="help"
          onPress={() => navigation.navigate('TarotTutorial', { tutorialKey: 'all', pendingLevelIndex: null })}
          accessibilityLabel={tc('actions.replayTutorial')}
        />
      }
      controls={
        <View style={styles.hand}>
          {rows.map((row, r) => (
            <View key={r} style={styles.handRow}>
              {row.map((card) => {
                const isSelected = selected.some((s) => sameCard(s, card));
                const dimmed = humanTaking && chienSeen ? !canSelect(card) && !isSelected : myTurnToPlay ? !legal.some((l) => sameCard(l, card)) : false;
                const pressable = (humanTaking && chienSeen) || myTurnToPlay;
                return (
                  <PlayingCard
                    key={cardId(card)}
                    card={card}
                    width={handW}
                    dimmed={dimmed}
                    selected={isSelected}
                    accentColor={accent}
                    onPress={pressable ? () => onCardPress(card) : undefined}
                  />
                );
              })}
            </View>
          ))}
        </View>
      }
      winOverlay={
        won ? (
          <WinOverlay
            visible={showResult}
            badge="🏆"
            showConfetti={showConfetti}
            confettiPalette={confettiPalette}
            title={t('game.winTitle')}
            subtitle={resultText}
            nextLabel={t('game.nextDeal')}
            onNext={nextLevel}
            unlockedTier={difficulty.hasNewUnlock ? difficulty.unlockedTier : null}
            onUnlockSeen={difficulty.markUnlockSeen}
          />
        ) : (
          <LevelFailedOverlay visible={showResult} badge="🃏" title={t('game.loseTitle')} subtitle={resultText} retryLabel={t('game.nextDeal')} onRetry={nextLevel} />
        )
      }
    >
      <View style={styles.board}>
        {renderSeat(2)}
        <View style={styles.middle}>
          {renderSeat(3)}
          <View style={[styles.table, { width: tableSize, height: tableSize }]}>
            {trickPlays.map((play) => (
              <Animated.View key={cardId(play.card)} entering={FadeIn.duration(160)} style={[styles.tableCard, positionStyle(play.seat)]}>
                <PlayingCard card={play.card} width={tableCardW} selected={trickWinnerSeat === play.seat} accentColor={accent} />
              </Animated.View>
            ))}
          </View>
          {renderSeat(1)}
        </View>
        {renderSeat(0)}
        <Text style={styles.status}>{statusText}</Text>

        {state.phase === 'bidding' && state.turn === 0 && (
          <View style={styles.bidRow}>
            {legalBids(state).map((bid) => (
              <TouchableOpacity
                key={bid}
                style={[styles.bidBtn, bid === 'pass' ? styles.bidPass : { backgroundColor: accent }]}
                onPress={() => {
                  void Haptics.selectionAsync();
                  updateDeal(levelIndex, applyBid(state, bid));
                }}
              >
                <Text style={[styles.bidText, bid !== 'pass' && styles.bidTextOnAccent]}>{bidName(bid)}</Text>
              </TouchableOpacity>
            ))}
          </View>
        )}

        {state.phase === 'discard' && !chienSeen && (
          <View style={styles.panel}>
            <Text style={styles.panelTitle}>{t('game.chienTitle')}</Text>
            <View style={styles.chienRow}>
              {state.chien.map((card) => (
                <PlayingCard key={cardId(card)} card={card} width={Math.min(44, handW)} />
              ))}
            </View>
            {humanTaking && (
              <TouchableOpacity style={[styles.bidBtn, { backgroundColor: accent }]} onPress={() => setChienSeenFor(dealKey)}>
                <Text style={[styles.bidText, styles.bidTextOnAccent]}>{t('game.continue')}</Text>
              </TouchableOpacity>
            )}
          </View>
        )}

        {humanTaking && chienSeen && (
          <View style={styles.panel}>
            <Text style={styles.panelTitle}>{t('game.discardTitle', { count: selected.length })}</Text>
            <Text style={styles.panelHint}>{t('game.discardHint')}</Text>
            <TouchableOpacity
              style={[styles.bidBtn, { backgroundColor: accent }, discardError(state, selected) !== null && styles.disabled]}
              disabled={discardError(state, selected) !== null}
              onPress={confirmDiscard}
            >
              <Text style={[styles.bidText, styles.bidTextOnAccent]}>{t('game.discardConfirm')}</Text>
            </TouchableOpacity>
          </View>
        )}
      </View>
    </GameScreenLayout>
  );
}

const useStyles = createThemedStyles((colors) => ({
  board: { width: '100%', alignItems: 'center', gap: 8, paddingHorizontal: 8 },
  middle: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', width: '100%' },
  table: {
    borderRadius: 999,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  tableCard: { position: 'absolute' },
  seat: {
    minWidth: 64,
    maxWidth: 84,
    alignItems: 'center',
    paddingVertical: 5,
    paddingHorizontal: 6,
    borderRadius: radii.md,
    backgroundColor: colors.surface2,
    borderWidth: 1.5,
    borderColor: 'transparent',
  },
  seatName: { color: colors.text, fontWeight: '700', fontSize: 13 },
  seatTag: { color: colors.textDim, fontSize: 11, fontWeight: '600', marginTop: 1 },
  seatCount: { color: colors.textFaint, fontFamily: fonts.mono, fontSize: 10, marginTop: 1 },
  status: { color: colors.textDim, fontSize: 13, minHeight: 18 },
  bidRow: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8 },
  bidBtn: { borderRadius: radii.md, paddingVertical: 10, paddingHorizontal: 14, alignItems: 'center' },
  bidPass: { backgroundColor: colors.surface2, borderWidth: 1, borderColor: colors.border },
  bidText: { color: colors.text, fontWeight: '700', fontSize: 14 },
  bidTextOnAccent: { color: '#1a1206' },
  disabled: { opacity: 0.4 },
  panel: { alignItems: 'center', gap: 8 },
  panelTitle: { color: colors.text, fontWeight: '700', fontSize: 15 },
  panelHint: { color: colors.textFaint, fontSize: 12 },
  chienRow: { flexDirection: 'row', gap: 4 },
  hand: { gap: 4, alignItems: 'center', paddingTop: 10 },
  handRow: { flexDirection: 'row', gap: 3 },
}));

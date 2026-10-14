import React, { useEffect, useRef, useState, type ReactNode } from 'react';
import { View, type LayoutChangeEvent } from 'react-native';
import * as Haptics from 'expo-haptics';
import { playSound } from '../../../sound/soundEngine';
import { createThemedStyles } from '../../../theme/createThemedStyles';
import { useLatestRef } from '../../../utils/useLatestRef';
import { submitWord, type SubmitOutcome, type WordWheelPlayerState } from '../engine';
import { pillFeedbackKind } from '../feedback';
import { wheelDiameterFor } from '../gridModel';
import type { WordWheelLevel } from '../types';
import CrosswordGrid, { type CrosswordGridHandle, type SlotEvent } from './CrosswordGrid';
import LetterFlight, { type LetterFlightHandle } from './LetterFlight';
import LetterWheel from './LetterWheel';
import WordPill, { type PillFeedback, type WordPillHandle } from './WordPill';

const PILL_HEIGHT = 48;
const SECTION_GAP = 12;

interface Props {
  level: WordWheelLevel;
  state: WordWheelPlayerState;
  /** The level language's accepted words (wordBankFor(level.language).valid). */
  validWords: ReadonlySet<string>;
  accent: string;
  /** Every submission that changes state, with what happened -- the screen
   * persists it and does the bookkeeping (bonus -> hints, win). */
  onSubmitted: (next: WordWheelPlayerState, outcome: SubmitOutcome) => void;
  disabled?: boolean;
  celebrate: boolean;
  onCelebrationDone?: () => void;
  /** Buttons for the wheel row's corners (shuffle/hint left, bonus right...). */
  leftActions?: ReactNode;
  rightActions?: ReactNode;
}

/**
 * The play area: crossword on top, word pill, then the wheel with its side
 * actions. Owns the submit choreography -- classify the word, and for a new
 * grid word measure the pill letters + target cells, launch the flight and
 * start the grid's landing in the same tick, so cells fill exactly as their
 * letters arrive.
 */
export default function WordWheelBoard({
  level,
  state,
  validWords,
  accent,
  onSubmitted,
  disabled = false,
  celebrate,
  onCelebrationDone,
  leftActions,
  rightActions,
}: Props) {
  const styles = useStyles();
  const [box, setBox] = useState({ width: 0, height: 0 });
  const [gridBox, setGridBox] = useState({ width: 0, height: 0 });
  const [liveWord, setLiveWord] = useState('');
  const [feedback, setFeedback] = useState<PillFeedback | null>(null);
  // `foundKey` ties the landing to the board it produced: once `found`
  // changes for any other reason (a hint completing a word), the landing no
  // longer applies and those cells fill straight away.
  const [landing, setLanding] = useState<(SlotEvent & { foundKey: string }) | null>(null);
  const [pulse, setPulse] = useState<SlotEvent | null>(null);

  const gridRef = useRef<CrosswordGridHandle>(null);
  const pillRef = useRef<WordPillHandle>(null);
  const flightRef = useRef<LetterFlightHandle>(null);
  const eventId = useRef(0);
  // Latest props for the async submit path below, which outlives a render.
  const latest = useLatestRef({ state, level, validWords, onSubmitted });
  // Submissions run one at a time: a target word waits a frame for
  // measurements, and the next word must classify against its result.
  const queue = useRef<Promise<void>>(Promise.resolve());
  // State as of the last processed submission -- ahead of `state` while the
  // screen's update is still in flight.
  const pendingState = useRef<WordWheelPlayerState | null>(null);

  async function process(word: string): Promise<void> {
    const { level: currentLevel, validWords: words, onSubmitted: report } = latest.current;
    const base = pendingState.current ?? latest.current.state;
    const { outcome, state: next } = submitWord(base, currentLevel, word, words);
    const id = ++eventId.current;

    if (outcome.kind === 'target') {
      const [from, to] = await Promise.all([
        pillRef.current?.measureLetters() ?? null,
        gridRef.current?.measureSlot(outcome.slotIndex) ?? null,
      ]);
      // Without measurements the cells still fill on the same schedule;
      // only the flight itself is skipped.
      if (from && to && from.length === to.length) flightRef.current?.launch({ letters: [...word], from, to });
      setLanding({ slotIndex: outcome.slotIndex, id, foundKey: next.found.join() });
      playSound('match');
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    } else if (outcome.kind === 'already-found') {
      setPulse({ slotIndex: outcome.slotIndex, id });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
    } else if (outcome.kind === 'bonus') {
      playSound('place');
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    } else if (outcome.kind === 'invalid') {
      playSound('error');
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    }

    setFeedback({ kind: pillFeedbackKind(outcome), id });
    if (next !== base) {
      pendingState.current = next;
      report(next, outcome);
    }
  }

  function handleSubmit(word: string): void {
    setLiveWord('');
    queue.current = queue.current.then(() => process(word)).catch(() => undefined);
  }

  // Any new state from the screen (our own report, a hint, a reset) means
  // it has caught up: it's the source of truth again.
  useEffect(() => {
    pendingState.current = null;
  }, [state]);

  const onBoxLayout = (event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    setBox((current) => (current.width === width && current.height === height ? current : { width, height }));
  };
  const onGridLayout = (event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    setGridBox((current) => (current.width === width && current.height === height ? current : { width, height }));
  };

  const diameter = box.width > 0 ? wheelDiameterFor(box.width, box.height) : 0;
  const activeLanding = landing && landing.foundKey === state.found.join() ? landing : null;

  return (
    <View style={styles.board} onLayout={onBoxLayout}>
      <View style={styles.gridArea} onLayout={onGridLayout}>
        <CrosswordGrid
          ref={gridRef}
          level={level}
          state={state}
          width={gridBox.width}
          height={gridBox.height}
          accent={accent}
          landing={activeLanding}
          pulse={pulse}
          celebrate={celebrate}
          onCelebrationDone={onCelebrationDone}
        />
      </View>

      <View style={{ marginVertical: SECTION_GAP }}>
        <WordPill ref={pillRef} word={liveWord} feedback={feedback} accent={accent} height={PILL_HEIGHT} />
      </View>

      {diameter > 0 && (
        <View style={[styles.wheelRow, { height: diameter }]}>
          <View style={[styles.actions, styles.actionsLeft]}>{leftActions}</View>
          <LetterWheel
            letters={level.letters}
            wheel={state.wheel}
            diameter={diameter}
            accent={accent}
            disabled={disabled}
            onSelectionChange={setLiveWord}
            onSubmit={handleSubmit}
          />
          <View style={[styles.actions, styles.actionsRight]}>{rightActions}</View>
        </View>
      )}

      <LetterFlight ref={flightRef} accent={accent} />
    </View>
  );
}

const useStyles = createThemedStyles(() => ({
  board: {
    flex: 1,
    alignSelf: 'stretch',
    paddingBottom: SECTION_GAP,
  },
  gridArea: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
  },
  wheelRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'center',
  },
  actions: {
    position: 'absolute',
    bottom: 0,
    top: 0,
    justifyContent: 'space-between',
    paddingVertical: 8,
  },
  actionsLeft: {
    left: 16,
  },
  actionsRight: {
    right: 16,
  },
}));

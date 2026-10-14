import React, { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { View } from 'react-native';
import Animated, {
  Easing,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { createThemedStyles } from '../../../theme/createThemedStyles';
import { useTheme } from '../../../theme/ThemeProvider';
import { fonts } from '../../../theme/tokens';
import type { PillFeedbackKind } from '../feedback';
import type { Rect } from '../flight';

export type { PillFeedbackKind } from '../feedback';

export interface PillFeedback {
  kind: PillFeedbackKind;
  /** Bumped per submission, so the same kind twice in a row still replays. */
  id: number;
}

export interface WordPillHandle {
  /** Window rects of the shown letters, in order -- where a found word's
   * letters take off from. Null when nothing is shown. */
  measureLetters: () => Promise<Rect[] | null>;
}

interface Props {
  /** The word being dragged; '' when no drag is in progress. */
  word: string;
  /** Result of the last release -- the pill plays it out, then hides. */
  feedback: PillFeedback | null;
  accent: string;
  height?: number;
}

const FADE_MS = 180;

/**
 * The word being built above the wheel. Grows letter by letter during a
 * drag, then shows the result of the release:
 * - target: vanishes at once -- copies of its letters fly into the grid
 *   (LetterFlight), measured from here via `measureLetters`
 * - bonus: floats up and shrinks away, gold
 * - already found: a double pulse
 * - invalid: a shake, red
 * - dismiss: a plain fade
 * Every release must send one of these, or the pill stays up.
 * A new drag starting mid-feedback cuts the feedback short and takes over.
 */
const WordPill = forwardRef<WordPillHandle, Props>(function WordPill({ word, feedback, accent, height = 48 }, ref) {
  const styles = useStyles();
  const { colors } = useTheme();
  const [shown, setShown] = useState('');
  const [tone, setTone] = useState<'building' | PillFeedbackKind>('building');

  const opacity = useSharedValue(0);
  const scale = useSharedValue(1);
  const shiftX = useSharedValue(0);
  const shiftY = useSharedValue(0);
  // Each drag/feedback bumps this; a fade that finishes after a newer drag
  // started must not hide the newer word.
  const generation = useRef(0);
  const letterRefs = useRef<Array<View | null>>([]);

  useImperativeHandle(ref, () => ({
    measureLetters: async () => {
      const nodes = letterRefs.current.slice(0, shown.length);
      if (shown === '' || nodes.some((node) => !node)) return null;
      return Promise.all(
        nodes.map(
          (node) =>
            new Promise<Rect>((resolve) =>
              (node as View).measureInWindow((x, y, width, height) => resolve({ x, y, width, height }))
            )
        )
      );
    },
  }));

  useEffect(() => {
    if (word === '') return;
    generation.current += 1;
    setShown(word);
    setTone('building');
    opacity.value = 1;
    shiftX.value = 0;
    shiftY.value = 0;
    scale.value = word.length === 1 ? 0.85 : 1.06;
    scale.value = withSpring(1, { damping: 14, stiffness: 380, mass: 0.5 });
  }, [word, opacity, scale, shiftX, shiftY]);

  function hideIfCurrent(gen: number): void {
    if (gen === generation.current) setShown('');
  }

  useEffect(() => {
    if (!feedback || shown === '') return;
    generation.current += 1;
    const gen = generation.current;
    setTone(feedback.kind);
    const done = (finished?: boolean) => {
      'worklet';
      if (finished) runOnJS(hideIfCurrent)(gen);
    };
    const fadeOut = (delay: number) => withDelay(delay, withTiming(0, { duration: FADE_MS }, done));

    switch (feedback.kind) {
      case 'target':
        // The flying copies take over from here; fading would show doubles.
        opacity.value = withTiming(0, { duration: 40 }, done);
        break;
      case 'bonus':
        shiftY.value = withTiming(-34, { duration: 420, easing: Easing.in(Easing.cubic) });
        scale.value = withTiming(0.55, { duration: 420, easing: Easing.in(Easing.cubic) });
        opacity.value = fadeOut(240);
        break;
      case 'already':
        scale.value = withSequence(
          withTiming(1.08, { duration: 110 }),
          withTiming(1, { duration: 110 }),
          withTiming(1.08, { duration: 110 }),
          withTiming(1, { duration: 110 })
        );
        opacity.value = fadeOut(460);
        break;
      case 'invalid':
        shiftX.value = withSequence(
          ...[-10, 10, -8, 8, -4, 0].map((x) => withTiming(x, { duration: 45, easing: Easing.linear }))
        );
        opacity.value = fadeOut(300);
        break;
      case 'dismiss':
        opacity.value = fadeOut(0);
        break;
    }
    // Plays once per submission (feedback.id); `shown` is read, not watched.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [feedback?.id]);

  const toneColor = {
    building: accent,
    target: colors.success,
    bonus: colors.gold,
    already: colors.warn,
    invalid: colors.signalRed,
    dismiss: accent,
  }[tone];

  const animatedStyle = useAnimatedStyle(() => ({
    opacity: opacity.value,
    transform: [{ translateX: shiftX.value }, { translateY: shiftY.value }, { scale: scale.value }],
  }));

  return (
    <View style={[styles.slot, { height }]} pointerEvents="none">
      {shown !== '' && (
        <Animated.View
          style={[styles.pill, { height, borderRadius: height / 2, backgroundColor: toneColor }, animatedStyle]}
          accessibilityLiveRegion="polite"
          accessibilityLabel={shown}
        >
          {[...shown].map((letter, i) => (
            <View
              key={i}
              ref={(node) => {
                letterRefs.current[i] = node;
              }}
            >
              <Animated.Text allowFontScaling={false} style={[styles.letter, { fontSize: height * 0.52 }]}>
                {letter}
              </Animated.Text>
            </View>
          ))}
        </Animated.View>
      )}
    </View>
  );
});

export default WordPill;

const useStyles = createThemedStyles(() => ({
  slot: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 18,
    gap: 2,
    minWidth: 56,
    justifyContent: 'center',
  },
  letter: {
    fontFamily: fonts.display,
    fontWeight: '800',
    color: '#ffffff',
    letterSpacing: 1,
  },
}));

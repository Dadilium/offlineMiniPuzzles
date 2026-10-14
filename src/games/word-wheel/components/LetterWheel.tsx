import React, { useEffect, useMemo, useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  Easing,
  interpolateColor,
  runOnJS,
  useAnimatedStyle,
  useDerivedValue,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import type { SharedValue } from 'react-native-reanimated';
import { playSound } from '../../../sound/soundEngine';
import { createThemedStyles } from '../../../theme/createThemedStyles';
import { useTheme } from '../../../theme/ThemeProvider';
import { fonts } from '../../../theme/tokens';
import {
  hitTile,
  nextPath,
  pointOnRing,
  positionAngle,
  shuffleTargetAngles,
  tilePositions,
  wheelMetrics,
  wordFromPath,
  type Point,
  type WheelMetrics,
} from '../wheelGeometry';

const SHUFFLE_MS = 420;
const LINE_FADE_MS = 160;
const APPEAR_MS = 260;

/** Animated tile angles: each tile sits at from + (to - from) * progress.
 * Only `progress` animates, so a shuffle is one timing on the UI thread
 * instead of one per tile. */
interface AngleState {
  from: SharedValue<number[]>;
  to: SharedValue<number[]>;
  progress: SharedValue<number>;
}

function liveAngle(tile: number, angles: AngleState): number {
  'worklet';
  const from = angles.from.value[tile];
  return from + (angles.to.value[tile] - from) * angles.progress.value;
}

function liveAngles(angles: AngleState): number[] {
  'worklet';
  return angles.from.value.map((_, tile) => liveAngle(tile, angles));
}

function tileCenter(tile: number, angles: AngleState, metrics: WheelMetrics): Point {
  'worklet';
  return pointOnRing(liveAngle(tile, angles), metrics);
}

interface TileProps {
  tile: number;
  letter: string;
  path: SharedValue<readonly number[]>;
  angles: AngleState;
  metrics: WheelMetrics;
  accent: string;
}

/** One letter. Its selected look (accent disc popping in, letter turning
 * white) is driven straight from the shared path, on the UI thread. */
function Tile({ tile, letter, path, angles, metrics, accent }: TileProps) {
  const { colors } = useTheme();
  const styles = useStyles();
  const size = metrics.tileRadius * 2;
  const selected = useDerivedValue(() =>
    withSpring(path.value.includes(tile) ? 1 : 0, { damping: 14, stiffness: 340, mass: 0.6 })
  );

  const positionStyle = useAnimatedStyle(() => {
    const center = tileCenter(tile, angles, metrics);
    return { left: center.x - metrics.tileRadius, top: center.y - metrics.tileRadius };
  });
  const discStyle = useAnimatedStyle(() => ({
    opacity: Math.min(1, Math.max(0, selected.value)),
    transform: [{ scale: 0.55 + 0.45 * selected.value }],
  }));
  const letterStyle = useAnimatedStyle(() => ({
    color: interpolateColor(Math.min(1, Math.max(0, selected.value)), [0, 1], [colors.text, '#ffffff']),
    transform: [{ scale: 1 + 0.1 * selected.value }],
  }));

  return (
    <Animated.View pointerEvents="none" style={[styles.tile, { width: size, height: size }, positionStyle]}>
      <Animated.View style={[styles.tileDisc, { borderRadius: metrics.tileRadius, backgroundColor: accent }, discStyle]} />
      <Animated.Text allowFontScaling={false} style={[styles.letter, { fontSize: metrics.tileRadius * 1.15 }, letterStyle]}>
        {letter}
      </Animated.Text>
    </Animated.View>
  );
}

interface SegmentProps {
  index: number;
  path: SharedValue<readonly number[]>;
  /** The path just released, kept while the line fades out. */
  fadingPath: SharedValue<readonly number[]>;
  fade: SharedValue<number>;
  finger: SharedValue<Point | null>;
  angles: AngleState;
  metrics: WheelMetrics;
  accent: string;
}

/**
 * Segment `index` of the connecting line: from the index-th selected letter
 * to the next one, or to the finger for the last selected letter. A rotated
 * rounded bar -- plain views, so the whole line is a handful of UI-thread
 * styles with no SVG re-render per frame.
 */
function Segment({ index, path, fadingPath, fade, finger, angles, metrics, accent }: SegmentProps) {
  const thickness = metrics.lineWidth;
  const style = useAnimatedStyle(() => {
    const active = path.value.length > 0;
    const current = active ? path.value : fadingPath.value;
    if (index >= current.length) return { opacity: 0 };
    const start = tileCenter(current[index], angles, metrics);
    let end: Point | null = null;
    if (index + 1 < current.length) end = tileCenter(current[index + 1], angles, metrics);
    else if (active) end = finger.value;
    if (!end) return { opacity: 0 };
    const length = Math.hypot(end.x - start.x, end.y - start.y) + thickness;
    return {
      opacity: active ? 1 : fade.value,
      width: length,
      left: (start.x + end.x) / 2 - length / 2,
      top: (start.y + end.y) / 2 - thickness / 2,
      transform: [{ rotate: `${Math.atan2(end.y - start.y, end.x - start.x)}rad` }],
    };
  });
  return (
    <Animated.View
      pointerEvents="none"
      style={[{ position: 'absolute', height: thickness, borderRadius: thickness / 2, backgroundColor: accent }, style]}
    />
  );
}

interface Props {
  /** The level's letters -- tile identity, stable for the whole level. */
  letters: readonly string[];
  /** Current wheel order (a permutation of `letters`); changing it spins
   * the tiles to their new spots. */
  wheel: readonly string[];
  diameter: number;
  accent: string;
  /** Blocks new drags (e.g. while a found word animates or after the win). */
  disabled?: boolean;
  /** The word being built, on every letter added or removed. */
  onSelectionChange: (word: string) => void;
  /** The finished word on release (may be shorter than 3 -- the engine ignores those). */
  onSubmit: (word: string) => void;
}

export default function LetterWheel({ letters, wheel, diameter, accent, disabled = false, onSelectionChange, onSubmit }: Props) {
  const styles = useStyles();
  const count = letters.length;
  const metrics = useMemo(() => wheelMetrics(diameter, count), [diameter, count]);
  const positions = useMemo(() => tilePositions(letters, wheel), [letters, wheel]);
  const restingAngles = useMemo(() => positions.map((position) => positionAngle(position, count)), [positions, count]);

  const angles: AngleState = {
    from: useSharedValue(restingAngles),
    to: useSharedValue(restingAngles),
    progress: useSharedValue(1),
  };
  const path = useSharedValue<readonly number[]>([]);
  const fadingPath = useSharedValue<readonly number[]>([]);
  const fade = useSharedValue(0);
  const finger = useSharedValue<Point | null>(null);
  const appear = useSharedValue(0);

  // A new level (new letters) snaps the tiles into place and replays the
  // entrance; a new order of the same letters is a shuffle and spins them.
  const lettersKey = letters.join('');
  const previousKey = useRef<string | null>(null);
  useEffect(() => {
    if (previousKey.current !== lettersKey) {
      previousKey.current = lettersKey;
      angles.from.value = restingAngles;
      angles.to.value = restingAngles;
      angles.progress.value = 1;
      appear.value = 0;
      appear.value = withTiming(1, { duration: APPEAR_MS, easing: Easing.out(Easing.cubic) });
      return;
    }
    const current = angles.from.value.map((from, tile) => from + (angles.to.value[tile] - from) * angles.progress.value);
    angles.from.value = current;
    angles.to.value = shuffleTargetAngles(current, positions);
    angles.progress.value = 0;
    angles.progress.value = withTiming(1, { duration: SHUFFLE_MS, easing: Easing.inOut(Easing.cubic) });
    // Shared values are stable refs; only the order/letters drive this.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lettersKey, positions]);

  const lastLength = useRef(0);

  function handlePathChange(next: readonly number[]): void {
    if (next.length > lastLength.current) playSound('tap');
    lastLength.current = next.length;
    void Haptics.selectionAsync();
    onSelectionChange(wordFromPath(next, letters));
  }

  function handleRelease(final: readonly number[]): void {
    lastLength.current = 0;
    onSubmit(wordFromPath(final, letters));
  }

  function release(): void {
    'worklet';
    if (path.value.length === 0) return;
    fadingPath.value = path.value;
    fade.value = 1;
    fade.value = withTiming(0, { duration: LINE_FADE_MS });
    path.value = [];
  }

  // Recreated each render (a cheap config object), so the JS callbacks
  // always see the current props. minDistance(0) starts tracking on touch
  // down, so the first letter lights up immediately.
  const pan = Gesture.Pan()
    .enabled(!disabled)
    .minDistance(0)
    .maxPointers(1)
    .shouldCancelWhenOutside(false)
    .onBegin((event) => {
      finger.value = { x: event.x, y: event.y };
      const tile = hitTile(finger.value, liveAngles(angles), metrics);
      if (tile < 0) return;
      path.value = [tile];
      runOnJS(handlePathChange)([tile]);
    })
    .onUpdate((event) => {
      finger.value = { x: event.x, y: event.y };
      const next = nextPath(path.value, hitTile(finger.value, liveAngles(angles), metrics));
      if (next === path.value) return;
      path.value = next;
      runOnJS(handlePathChange)(next);
    })
    .onEnd(() => {
      if (path.value.length > 0) runOnJS(handleRelease)(path.value);
    })
    .onFinalize(() => {
      release();
      finger.value = null;
    });

  const wheelStyle = useAnimatedStyle(() => ({
    opacity: appear.value,
    transform: [{ scale: 0.9 + 0.1 * appear.value }],
  }));

  const tiles = letters.map((letter, tile) => (
    <Tile key={tile} tile={tile} letter={letter} path={path} angles={angles} metrics={metrics} accent={accent} />
  ));
  const segments = letters.map((_, index) => (
    <Segment
      key={index}
      index={index}
      path={path}
      fadingPath={fadingPath}
      fade={fade}
      finger={finger}
      angles={angles}
      metrics={metrics}
      accent={accent}
    />
  ));

  return (
    <GestureDetector gesture={pan}>
      <Animated.View
        accessibilityLabel={wheel.join(' ')}
        style={[styles.wheel, { width: diameter, height: diameter, borderRadius: diameter / 2 }, wheelStyle]}
      >
        <View style={StyleSheet.absoluteFill} pointerEvents="none">
          {segments}
        </View>
        {tiles}
      </Animated.View>
    </GestureDetector>
  );
}

const useStyles = createThemedStyles((colors) => ({
  wheel: {
    alignSelf: 'center',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    shadowColor: '#000000',
    shadowOpacity: 0.18,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 6 },
    elevation: 6,
  },
  tile: {
    position: 'absolute',
    alignItems: 'center',
    justifyContent: 'center',
  },
  tileDisc: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  letter: {
    fontFamily: fonts.display,
    fontWeight: '800',
    color: colors.text,
  },
}));

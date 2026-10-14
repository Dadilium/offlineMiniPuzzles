import React, { forwardRef, useEffect, useImperativeHandle, useMemo, useRef } from 'react';
import { View } from 'react-native';
import Animated, {
  interpolateColor,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { createThemedStyles } from '../../../theme/createThemedStyles';
import { fonts } from '../../../theme/tokens';
import { cellKey, type WordWheelPlayerState } from '../engine';
import type { Rect } from '../flight';
import { slotCells } from '../generation';
import { cellRect, gridCellSize, gridCells, landingDelays, waveDelay, type GridCell } from '../gridModel';
import type { WordWheelLevel } from '../types';

/** A one-off event aimed at one grid word; `id` makes a repeat replay. */
export interface SlotEvent {
  slotIndex: number;
  id: number;
}

export interface CrosswordGridHandle {
  /** Window-coordinate tile rects of a word's cells, in letter order -- the
   * flight overlay's landing spots. Null if the grid isn't laid out yet. */
  measureSlot: (slotIndex: number) => Promise<Rect[] | null>;
}

interface Props {
  level: WordWheelLevel;
  state: WordWheelPlayerState;
  /** The box the grid may fill; cells size themselves to fit it. */
  width: number;
  height: number;
  accent: string;
  /** The word just typed -- its cells fill as the flying letters land. */
  landing: SlotEvent | null;
  /** An already-found word typed again -- its cells pulse. */
  pulse: SlotEvent | null;
  celebrate: boolean;
  /** Fired once the win wave has actually finished (not a guessed duration). */
  onCelebrationDone?: () => void;
}

interface CellProps {
  cell: GridCell;
  size: number;
  accent: string;
  /** When this cell's landing/fill should play, if the latest change involves it. */
  delay: number | undefined;
  landingId: number | null;
  pulseId: number | null;
  celebrateDelay: number | null;
  isLastToCelebrate: boolean;
  onCelebrationSettled: () => void;
}

const POP = { damping: 9, stiffness: 420, mass: 0.6 };

function CellView({ cell, size, accent, delay, landingId, pulseId, celebrateDelay, isLastToCelebrate, onCelebrationSettled }: CellProps) {
  const styles = useStyles();
  const rect = cellRect(cell.r, cell.c, size);
  const fill = useSharedValue(cell.status === 'found' ? 1 : 0);
  const letter = useSharedValue(cell.status === 'hidden' ? 0 : 1);
  const scale = useSharedValue(0);
  const previousStatus = useRef(cell.status);

  // Entrance: tiles pop in along the diagonal when the grid mounts (a new level).
  useEffect(() => {
    scale.value = withDelay(waveDelay(cell.r, cell.c) * 0.6, withSpring(1, { damping: 12, stiffness: 260 }));
    // Mount only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const before = previousStatus.current;
    previousStatus.current = cell.status;
    if (before === cell.status) return;
    const at = delay ?? 0;
    if (cell.status === 'hidden') {
      // Level reset: back to empty, no fanfare.
      fill.value = 0;
      letter.value = 0;
      return;
    }
    if (cell.status === 'found') {
      fill.value = withDelay(at, withTiming(1, { duration: 90 }));
      letter.value = withDelay(at, withTiming(1, { duration: 60 }));
    } else {
      letter.value = withTiming(1, { duration: 180 });
    }
    scale.value = withDelay(at, withSequence(withSpring(1.18, POP), withSpring(1, POP)));
  }, [cell.status, delay, fill, letter, scale]);

  // A typed word landing on a crossing that was already filled still gets a bump.
  useEffect(() => {
    if (landingId === null || delay === undefined || previousStatus.current !== 'found' || fill.value < 1) return;
    scale.value = withDelay(delay, withSequence(withSpring(1.12, POP), withSpring(1, POP)));
    // Keyed on the landing event only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [landingId]);

  useEffect(() => {
    if (pulseId === null) return;
    scale.value = withSequence(
      withTiming(1.12, { duration: 110 }),
      withTiming(1, { duration: 110 }),
      withTiming(1.12, { duration: 110 }),
      withTiming(1, { duration: 110 })
    );
  }, [pulseId, scale]);

  useEffect(() => {
    if (celebrateDelay === null) return;
    scale.value = withDelay(
      celebrateDelay,
      withSequence(
        withSpring(1.2, { duration: 220, dampingRatio: 0.55 }),
        withSpring(1, { duration: 220, dampingRatio: 0.7 }, (finished) => {
          if (finished && isLastToCelebrate) runOnJS(onCelebrationSettled)();
        })
      )
    );
  }, [celebrateDelay, isLastToCelebrate, onCelebrationSettled, scale]);

  const tileStyle = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));
  const fillStyle = useAnimatedStyle(() => ({ opacity: fill.value }));
  const letterStyle = useAnimatedStyle(() => ({
    opacity: letter.value,
    color: interpolateColor(fill.value, [0, 1], [accent, '#ffffff']),
  }));

  const radius = rect.width * 0.2;
  return (
    <Animated.View
      style={[styles.tile, { left: rect.x, top: rect.y, width: rect.width, height: rect.height, borderRadius: radius }, tileStyle]}
    >
      <Animated.View style={[styles.fill, { borderRadius: radius, backgroundColor: accent }, fillStyle]} />
      <Animated.Text allowFontScaling={false} style={[styles.letter, { fontSize: rect.height * 0.6 }, letterStyle]}>
        {cell.letter}
      </Animated.Text>
    </Animated.View>
  );
}

/**
 * The crossword. Purely a view of `gridCells(level, state)` plus one-off
 * events (landing, pulse, win wave). Mount it with a per-level `key` so a
 * new level gets a fresh entrance.
 */
const CrosswordGrid = forwardRef<CrosswordGridHandle, Props>(function CrosswordGrid(
  { level, state, width, height, accent, landing, pulse, celebrate, onCelebrationDone },
  ref
) {
  const styles = useStyles();
  const containerRef = useRef<View>(null);
  const size = gridCellSize(level.rows, level.cols, width, height);
  const cells = useMemo(() => gridCells(level, state), [level, state]);

  // `found` from the previous render, to tell which words just completed.
  // Read during render, written after commit, so every render compares
  // against what was last on screen.
  const previousFound = useRef<readonly number[]>(state.found);
  const delays = useMemo(
    () => landingDelays(level, previousFound.current, state.found, landing?.slotIndex ?? null),
    // Recomputed per landing event, not per landing object identity.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [level, state.found, landing?.id]
  );
  useEffect(() => {
    previousFound.current = state.found;
  }, [state.found]);

  const pulseCells = useMemo(
    () => new Set(pulse ? slotCells(level.slots[pulse.slotIndex]).map(cellKey) : []),
    [level, pulse]
  );

  const celebrationFired = useRef(false);
  useEffect(() => {
    if (!celebrate) celebrationFired.current = false;
  }, [celebrate]);
  const handleCelebrationSettled = () => {
    if (celebrationFired.current) return;
    celebrationFired.current = true;
    onCelebrationDone?.();
  };
  const maxWave = cells.reduce((max, cell) => Math.max(max, waveDelay(cell.r, cell.c)), 0);

  useImperativeHandle(
    ref,
    () => ({
      measureSlot: (slotIndex) =>
        new Promise((resolve) => {
          const node = containerRef.current;
          if (!node || size === 0) return resolve(null);
          node.measureInWindow((x, y) => {
            resolve(
              slotCells(level.slots[slotIndex]).map((cell) => {
                const local = cellRect(cell.r, cell.c, size);
                return { ...local, x: x + local.x, y: y + local.y };
              })
            );
          });
        }),
    }),
    [level, size]
  );

  return (
    <View
      ref={containerRef}
      style={[styles.grid, { width: size * level.cols, height: size * level.rows }]}
      accessibilityLabel={`${state.found.length} / ${level.slots.length}`}
    >
      {size > 0 &&
        cells.map((cell) => (
          <CellView
            key={cell.key}
            cell={cell}
            size={size}
            accent={accent}
            delay={delays.get(cell.key)}
            landingId={landing?.id ?? null}
            pulseId={pulseCells.has(cell.key) ? (pulse?.id ?? null) : null}
            celebrateDelay={celebrate ? waveDelay(cell.r, cell.c) : null}
            isLastToCelebrate={celebrate && waveDelay(cell.r, cell.c) === maxWave}
            onCelebrationSettled={handleCelebrationSettled}
          />
        ))}
    </View>
  );
});

export default CrosswordGrid;

const useStyles = createThemedStyles((colors) => ({
  grid: {
    alignSelf: 'center',
  },
  tile: {
    position: 'absolute',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  fill: {
    position: 'absolute',
    top: -1,
    right: -1,
    bottom: -1,
    left: -1,
  },
  letter: {
    fontFamily: fonts.display,
    fontWeight: '800',
  },
}));

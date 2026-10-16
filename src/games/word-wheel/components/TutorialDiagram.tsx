import React from 'react';
import { Text, View } from 'react-native';
import { createThemedStyles } from '../../../theme/createThemedStyles';
import { useTheme } from '../../../theme/ThemeProvider';
import { fonts } from '../../../theme/tokens';
import { initialPlayerState } from '../engine';
import { cellRect, gridCells } from '../gridModel';
import type { WordWheelLevel } from '../types';
import { pointOnRing, positionAngle, wheelMetrics } from '../wheelGeometry';

export interface TutorialSceneSpec {
  /** Optional crossword, with these slot indices shown as found. */
  grid?: { level: WordWheelLevel; found: number[] };
  /** Wheel letters in order, and the tile indices selected (in drag order). */
  wheel: { letters: string[]; path: number[] };
  /** Word pill above the wheel. */
  pill?: { word: string; tone: 'building' | 'bonus' };
}

// Sized so the tallest scene (3-row grid + pill + wheel, ~218pt) fits the
// tutorial's 240pt diagram box.
const WHEEL_SIZE = 116;
const CELL_SIZE = 20;

function MiniWheel({ letters, path, accent }: { letters: string[]; path: number[]; accent: string }) {
  const styles = useStyles();
  const metrics = wheelMetrics(WHEEL_SIZE, letters.length);
  const centers = letters.map((_, i) => pointOnRing(positionAngle(i, letters.length), metrics));
  const segments = path.slice(1).map((tile, i) => ({ from: centers[path[i]], to: centers[tile] }));

  return (
    <View style={[styles.wheel, { width: WHEEL_SIZE, height: WHEEL_SIZE, borderRadius: WHEEL_SIZE / 2 }]}>
      {segments.map(({ from, to }, i) => {
        const length = Math.hypot(to.x - from.x, to.y - from.y) + metrics.lineWidth;
        return (
          <View
            key={i}
            style={{
              position: 'absolute',
              width: length,
              height: metrics.lineWidth,
              borderRadius: metrics.lineWidth / 2,
              backgroundColor: accent,
              left: (from.x + to.x) / 2 - length / 2,
              top: (from.y + to.y) / 2 - metrics.lineWidth / 2,
              transform: [{ rotate: `${Math.atan2(to.y - from.y, to.x - from.x)}rad` }],
            }}
          />
        );
      })}
      {letters.map((letter, i) => {
        const selected = path.includes(i);
        return (
          <View
            key={i}
            style={[
              styles.tile,
              {
                width: metrics.tileRadius * 2,
                height: metrics.tileRadius * 2,
                borderRadius: metrics.tileRadius,
                left: centers[i].x - metrics.tileRadius,
                top: centers[i].y - metrics.tileRadius,
                backgroundColor: selected ? accent : 'transparent',
              },
            ]}
          >
            <Text style={[styles.tileLetter, { fontSize: metrics.tileRadius * 1.1 }, selected && styles.onAccent]}>{letter}</Text>
          </View>
        );
      })}
    </View>
  );
}

function MiniGrid({ level, found, accent }: { level: WordWheelLevel; found: number[]; accent: string }) {
  const styles = useStyles();
  const cells = gridCells(level, { ...initialPlayerState(level), found });
  return (
    <View style={{ width: level.cols * CELL_SIZE, height: level.rows * CELL_SIZE }}>
      {cells.map((cell) => {
        const rect = cellRect(cell.r, cell.c, CELL_SIZE);
        const isFound = cell.status === 'found';
        return (
          <View
            key={cell.key}
            style={[
              styles.cell,
              { left: rect.x, top: rect.y, width: rect.width, height: rect.height, borderRadius: rect.width * 0.2 },
              isFound && { backgroundColor: accent, borderColor: accent },
            ]}
          >
            {isFound && <Text style={[styles.cellLetter, styles.onAccent]}>{cell.letter}</Text>}
          </View>
        );
      })}
    </View>
  );
}

/** Static illustration for one tutorial step: grid (optional), pill, wheel. */
export function TutorialScene({ spec }: { spec: TutorialSceneSpec }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const accent = colors.success;
  return (
    <View style={styles.scene}>
      {spec.grid && <MiniGrid level={spec.grid.level} found={spec.grid.found} accent={accent} />}
      <View style={styles.pillSlot}>
        {spec.pill && (
          <View style={[styles.pill, { backgroundColor: spec.pill.tone === 'bonus' ? colors.gold : accent }]}>
            <Text style={[styles.pillText, styles.onAccent]}>{spec.pill.word}</Text>
          </View>
        )}
      </View>
      <MiniWheel letters={spec.wheel.letters} path={spec.wheel.path} accent={accent} />
    </View>
  );
}

const useStyles = createThemedStyles((colors) => ({
  scene: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 6, overflow: 'hidden' },
  wheel: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  tile: { position: 'absolute', alignItems: 'center', justifyContent: 'center' },
  tileLetter: { fontFamily: fonts.display, fontWeight: '800', color: colors.text },
  onAccent: { color: '#ffffff' },
  cell: {
    position: 'absolute',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  cellLetter: { fontFamily: fonts.display, fontWeight: '800', fontSize: 11 },
  pillSlot: { height: 30, justifyContent: 'center' },
  pill: { borderRadius: 15, paddingHorizontal: 14, height: 30, justifyContent: 'center' },
  pillText: { fontFamily: fonts.display, fontWeight: '800', fontSize: 15, letterSpacing: 1.5 },
}));

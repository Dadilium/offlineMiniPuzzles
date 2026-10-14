import React from 'react';
import Svg, { Circle, Polyline, Rect } from 'react-native-svg';

const LETTER_DOTS = [0, 1, 2, 3, 4].map((i) => {
  const angle = -Math.PI / 2 + (i / 5) * Math.PI * 2;
  return { x: 32 + 15 * Math.cos(angle), y: 40 + 15 * Math.sin(angle) };
});
// A drag connecting three of the five letters.
const PATH = [LETTER_DOTS[4], LETTER_DOTS[0], LETTER_DOTS[1], LETTER_DOTS[2]];

/** A letter wheel with a drag line, under a strip of crossword tiles -- Library grid card motif for Word Wheel. */
export default function WordWheelCardArt({ size, color }: { size: number; color: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 64 64" fill="none">
      {[14, 23, 32, 41].map((x, i) => (
        <Rect key={x} x={x} y={6} width={8} height={8} rx={2} fill={i < 3 ? color : 'transparent'} stroke={color} strokeWidth={1.5} opacity={i < 3 ? 0.9 : 0.5} />
      ))}
      <Circle cx={32} cy={40} r={21} fill="transparent" stroke={color} strokeWidth={2} opacity={0.5} />
      <Polyline
        points={PATH.map((p) => `${p.x},${p.y}`).join(' ')}
        stroke={color}
        strokeWidth={3}
        strokeLinecap="round"
        strokeLinejoin="round"
        opacity={0.85}
      />
      {LETTER_DOTS.map((p, i) => (
        <Circle key={i} cx={p.x} cy={p.y} r={4.5} fill={i === 3 ? 'transparent' : color} stroke={color} strokeWidth={1.5} />
      ))}
    </Svg>
  );
}

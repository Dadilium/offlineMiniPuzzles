import React from 'react';
import Svg, { Path, Rect, Text as SvgText } from 'react-native-svg';

/** Three fanned cards, the front one a trump -- Library grid card motif for Tarot. */
export default function TarotCardArt({ size, color }: { size: number; color: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 64 64" fill="none">
      <Rect x={10} y={14} width={24} height={36} rx={3} fill={`${color}1F`} stroke={color} strokeWidth={1.5} opacity={0.6} transform="rotate(-16 22 32)" />
      <Rect x={20} y={11} width={24} height={36} rx={3} fill={`${color}33`} stroke={color} strokeWidth={1.5} opacity={0.8} />
      <Rect x={30} y={14} width={24} height={36} rx={3} fill={`${color}40`} stroke={color} strokeWidth={2} transform="rotate(14 42 32)" />
      <SvgText x={43} y={38} fontSize={14} fontWeight="700" fill={color} textAnchor="middle" transform="rotate(14 42 32)">
        21
      </SvgText>
      <Path d="M27 19 l2 4 4 0.5 -3 3 0.8 4 -3.8 -2 -3.8 2 0.8 -4 -3 -3 4 -0.5z" fill={color} opacity={0.8} />
    </Svg>
  );
}

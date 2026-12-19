import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { translateDynamic } from '../../../i18n/dynamicKey';
import { fonts } from '../../../theme/tokens';
import type { Card } from '../types';

// Original, text-and-shape card faces: a corner index and a large centre
// mark. Faces stay light in both themes, like real cards on a dark table.

export const CARD_ASPECT = 1.45;

const SUIT_SYMBOL: Record<string, string> = { S: '♠', H: '♥', D: '♦', C: '♣' };
const RED = '#d62839';
const BLACK = '#1d2230';
const TRUMP_INK = '#4338ca';

export function useRankLabel(): (card: Card) => string {
  const { t } = useTranslation('tarot');
  return (card: Card) => {
    if (card.suit === 'X') return '★';
    if (card.suit === 'T' || card.rank <= 10) return String(card.rank);
    return translateDynamic(t, `ranks.${card.rank}`);
  };
}

interface Props {
  card: Card;
  width: number;
  /** Not playable right now -- drawn faded. */
  dimmed?: boolean;
  /** Picked (e.g. for the discard) -- lifted with an outline. */
  selected?: boolean;
  accentColor?: string;
  onPress?: () => void;
  accessibilityLabel?: string;
}

export default function PlayingCard({ card, width, dimmed, selected, accentColor = '#3563e9', onPress, accessibilityLabel }: Props) {
  const rankLabel = useRankLabel();
  const { t } = useTranslation('tarot');
  const height = Math.round(width * CARD_ASPECT);
  const isTrump = card.suit === 'T';
  const isExcuse = card.suit === 'X';
  const ink = isTrump || isExcuse ? TRUMP_INK : card.suit === 'H' || card.suit === 'D' ? RED : BLACK;
  const corner = Math.max(9, Math.round(width * 0.3));
  const centre = Math.round(width * (isTrump ? 0.5 : 0.55));
  const symbol = isExcuse ? '★' : isTrump ? String(card.rank) : SUIT_SYMBOL[card.suit];

  const face = (
    <View
      style={[
        styles.card,
        {
          width,
          height,
          borderRadius: Math.max(4, width * 0.12),
          backgroundColor: isTrump || isExcuse ? '#fff4d6' : '#fdfcf8',
          borderColor: selected ? accentColor : '#c9ccd6',
          borderWidth: selected ? 2 : StyleSheet.hairlineWidth * 2,
          opacity: dimmed ? 0.4 : 1,
          transform: [{ translateY: selected ? -Math.round(width * 0.25) : 0 }],
        },
      ]}
    >
      <Text style={[styles.corner, { color: ink, fontSize: corner, lineHeight: corner * 1.1 }]} numberOfLines={1}>
        {isExcuse ? '' : rankLabel(card)}
        {!isTrump && !isExcuse ? SUIT_SYMBOL[card.suit] : ''}
      </Text>
      <View style={styles.centre}>
        <Text style={[styles.centreText, { color: ink, fontSize: centre, fontFamily: isTrump ? fonts.display : undefined }]} numberOfLines={1}>
          {symbol}
        </Text>
        {isExcuse && width >= 40 && <Text style={[styles.excuseLabel, { color: ink, fontSize: Math.max(8, width * 0.17) }]}>{t('game.excuse')}</Text>}
      </View>
      {isTrump && <View style={[styles.trumpBand, { backgroundColor: ink }]} />}
    </View>
  );

  if (!onPress) return face;
  return (
    <TouchableOpacity onPress={onPress} disabled={dimmed} accessibilityRole="button" accessibilityLabel={accessibilityLabel} activeOpacity={0.75}>
      {face}
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  card: {
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOpacity: 0.25,
    shadowRadius: 2,
    shadowOffset: { width: 0, height: 1 },
    elevation: 2,
  },
  corner: { position: 'absolute', top: 2, left: 3, fontWeight: '700' },
  centre: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingTop: 6 },
  centreText: { fontWeight: '700' },
  excuseLabel: { fontWeight: '600', marginTop: -2 },
  trumpBand: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 3, opacity: 0.7 },
});

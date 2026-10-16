import React, { useEffect } from 'react';
import { Modal, Pressable, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { createThemedStyles } from '../../../theme/createThemedStyles';
import { fonts, radii } from '../../../theme/tokens';
import { BONUS_WORDS_PER_HINT } from '../engine';

interface Props {
  visible: boolean;
  /** This board's bonus words, in the order found. */
  words: readonly string[];
  /** Words that didn't count this time (an earlier play already counted them). */
  repeatWords: readonly string[];
  /** Bonus words toward the next free hint (0..BONUS_WORDS_PER_HINT-1). */
  progress: number;
  /** Every bonus word ever counted -- shown so a counter that just wrapped
   * to 0 after earning a hint reads as progress, not as a reset. */
  lifetimeTotal: number;
  accent: string;
  onClose: () => void;
}

/** This level's bonus words plus progress toward the next free hint. */
export default function BonusWordsSheet({ visible, words, repeatWords, progress, lifetimeTotal, accent, onClose }: Props) {
  const styles = useStyles();
  const { t } = useTranslation('word-wheel');
  const fill = useSharedValue(0);

  useEffect(() => {
    if (visible) fill.value = withTiming(progress / BONUS_WORDS_PER_HINT, { duration: 420, easing: Easing.out(Easing.cubic) });
    else fill.value = 0;
  }, [visible, progress, fill]);

  const fillStyle = useAnimatedStyle(() => ({ width: `${fill.value * 100}%` }));

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel={t('game.bonusClose')}>
        {/* Swallows taps so pressing the card doesn't close it. */}
        <Pressable style={styles.card} onPress={() => undefined}>
          <Text style={styles.title}>{t('game.bonusTitle')}</Text>

          {words.length === 0 ? (
            <Text style={styles.empty}>{t('game.bonusEmpty')}</Text>
          ) : (
            <View style={styles.words}>
              {words.map((word) => {
                const repeat = repeatWords.includes(word);
                return (
                  <View key={word} style={[styles.chip, { borderColor: accent }, repeat && styles.chipRepeat]}>
                    <Text style={[styles.chipText, repeat && styles.chipTextRepeat]}>{word}</Text>
                  </View>
                );
              })}
            </View>
          )}
          {repeatWords.length > 0 && <Text style={styles.note}>{t('game.bonusRepeatNote')}</Text>}

          <View style={styles.track}>
            <Animated.View style={[styles.trackFill, { backgroundColor: accent }, fillStyle]} />
          </View>
          <Text style={styles.progress}>{t('game.bonusProgress', { progress, goal: BONUS_WORDS_PER_HINT })}</Text>
          {lifetimeTotal > 0 && <Text style={styles.total}>{t('game.bonusTotal', { count: lifetimeTotal })}</Text>}

          <Pressable style={[styles.close, { backgroundColor: accent }]} onPress={onClose}>
            <Text style={styles.closeText}>{t('game.bonusClose')}</Text>
          </Pressable>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const useStyles = createThemedStyles((colors) => ({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.55)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  card: {
    width: '100%',
    maxWidth: 360,
    backgroundColor: colors.surface,
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 20,
    gap: 14,
  },
  title: { fontFamily: fonts.display, fontWeight: '700', fontSize: 18, color: colors.text, textAlign: 'center' },
  empty: { fontSize: 13.5, lineHeight: 20, color: colors.textDim, textAlign: 'center' },
  words: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, justifyContent: 'center' },
  chip: { borderWidth: 1.5, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 5, backgroundColor: colors.surface2 },
  chipText: { fontFamily: fonts.display, fontWeight: '700', fontSize: 14, letterSpacing: 1, color: colors.text },
  chipRepeat: { borderColor: colors.border, opacity: 0.6 },
  chipTextRepeat: { color: colors.textDim },
  note: { fontSize: 12, lineHeight: 17, color: colors.textFaint, textAlign: 'center' },
  total: { fontSize: 12, color: colors.textFaint, textAlign: 'center', marginTop: -8 },
  track: { height: 8, borderRadius: 4, backgroundColor: colors.surface3, overflow: 'hidden' },
  trackFill: { height: 8, borderRadius: 4 },
  progress: { fontSize: 12.5, color: colors.textDim, textAlign: 'center' },
  close: { borderRadius: radii.md, paddingVertical: 12, alignItems: 'center' },
  closeText: { color: '#fff', fontWeight: '600', fontSize: 14 },
}));

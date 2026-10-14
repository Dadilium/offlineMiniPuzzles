import React from 'react';
import { ActivityIndicator, Text, TouchableOpacity, View } from 'react-native';
import Animated, { FadeIn, ZoomIn } from 'react-native-reanimated';
import { Ionicons } from '@expo/vector-icons';
import { fonts, radii } from '../theme/tokens';
import { createThemedStyles } from '../theme/createThemedStyles';
import { usePlayOnShow } from '../sound/usePlayOnShow';

export interface RewardedContinueAction {
  label: string;
  /** Small line under the button telling the player an ad will play. */
  adNote: string;
  /** Shown in place of `label` until a rewarded ad has loaded. */
  loadingLabel: string;
  isAdReady: boolean;
  onPress: () => void;
}

interface Props {
  visible: boolean;
  badge: string;
  title: string;
  subtitle: string;
  retryLabel: string;
  onRetry: () => void;
  /** Optional ad-gated "keep going from here" action. When present it becomes
   * the primary button and retry drops to a secondary one. */
  continueAction?: RewardedContinueAction;
}

/** Lose-state counterpart to WinOverlay -- for games with a mistake budget
 * (e.g. Arrows' hearts). Same absolutely-positioned overlay approach as
 * WinOverlay, for the same reason: no native <Modal> under navigation.replace. */
export default function LevelFailedOverlay({ visible, badge, title, subtitle, retryLabel, onRetry, continueAction }: Props) {
  const styles = useStyles();
  usePlayOnShow(visible, 'fail');
  if (!visible) return null;
  return (
    <Animated.View entering={FadeIn.duration(220)} style={styles.backdrop} pointerEvents="box-none">
      <Animated.View entering={ZoomIn.delay(80).springify()} style={styles.card}>
        <Text style={styles.badge}>{badge}</Text>
        <Text style={styles.title}>{title}</Text>
        <Text style={styles.sub}>{subtitle}</Text>
        {continueAction && <ContinueButton action={continueAction} />}
        <TouchableOpacity style={continueAction ? styles.secondaryButton : styles.button} onPress={onRetry} activeOpacity={0.85}>
          <Text style={continueAction ? styles.secondaryButtonText : styles.buttonText}>{retryLabel}</Text>
        </TouchableOpacity>
      </Animated.View>
    </Animated.View>
  );
}

function ContinueButton({ action }: { action: RewardedContinueAction }) {
  const styles = useStyles();
  const { label, adNote, loadingLabel, isAdReady, onPress } = action;
  return (
    <View style={styles.continueWrap}>
      <TouchableOpacity
        style={[styles.button, !isAdReady && styles.buttonPending]}
        onPress={onPress}
        disabled={!isAdReady}
        activeOpacity={0.85}
        accessibilityLabel={`${label}. ${adNote}`}
        accessibilityState={{ disabled: !isAdReady, busy: !isAdReady }}
      >
        {isAdReady ? (
          <Animated.View key="ready" entering={FadeIn.duration(200)} style={styles.buttonRow}>
            <Ionicons name="videocam" size={16} color="#fff" />
            <Text style={styles.buttonText}>{label}</Text>
          </Animated.View>
        ) : (
          <View style={styles.buttonRow}>
            <ActivityIndicator size="small" color="#fff" />
            <Text style={styles.buttonText}>{loadingLabel}</Text>
          </View>
        )}
      </TouchableOpacity>
      <Text style={styles.adNote}>{adNote}</Text>
    </View>
  );
}

const useStyles = createThemedStyles((colors) => ({
  backdrop: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(5,6,10,0.72)', alignItems: 'center', justifyContent: 'center', zIndex: 50 },
  card: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.xl,
    paddingVertical: 26,
    paddingHorizontal: 24,
    alignItems: 'center',
    width: '78%',
  },
  badge: { fontSize: 34, marginBottom: 8 },
  title: { fontFamily: fonts.display, fontWeight: '700', fontSize: 18, color: colors.text, marginBottom: 4, textAlign: 'center' },
  sub: { fontSize: 12.5, color: colors.textDim, marginBottom: 18, textAlign: 'center' },
  button: { backgroundColor: colors.accent, borderRadius: 14, paddingVertical: 13, paddingHorizontal: 18, alignSelf: 'stretch', alignItems: 'center' },
  buttonText: { color: '#fff', fontWeight: '600', fontSize: 14 },
  buttonPending: { opacity: 0.6 },
  buttonRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  continueWrap: { alignSelf: 'stretch', marginBottom: 10 },
  adNote: { fontSize: 11, color: colors.textDim, textAlign: 'center', marginTop: 6 },
  secondaryButton: {
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    paddingVertical: 12,
    paddingHorizontal: 18,
    alignSelf: 'stretch',
    alignItems: 'center',
  },
  secondaryButtonText: { color: colors.text, fontWeight: '600', fontSize: 14 },
}));

import React, { useCallback } from 'react';
import { Alert } from 'react-native';
import { useTranslation } from 'react-i18next';
import IconButton from './IconButton';

interface Props {
  /** Runs only once the player confirms the reset. */
  onReset: () => void;
}

/** Topbar reset button shared by every game screen. A stray tap would wipe
 * the player's board, so it asks for confirmation first. */
export default function ResetLevelButton({ onReset }: Props) {
  const { t } = useTranslation('common');

  const onPress = useCallback(() => {
    Alert.alert(t('resetConfirm.title'), t('resetConfirm.message'), [
      { text: t('resetConfirm.cancelAction'), style: 'cancel' },
      { text: t('resetConfirm.confirmAction'), style: 'destructive', onPress: onReset },
    ]);
  }, [onReset, t]);

  return <IconButton name="refresh-outline" onPress={onPress} accessibilityLabel={t('actions.resetLevel')} />;
}

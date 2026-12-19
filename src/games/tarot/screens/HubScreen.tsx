import React from 'react';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useTranslation } from 'react-i18next';
import GameHubScreen from '../../../components/GameHubScreen';
import { useHubDifficulty } from '../../../components/useHubDifficulty';
import { useTheme } from '../../../theme/ThemeProvider';
import { getResumeIndex } from '../../../utils/levelProgress';
import TarotCardArt from '../CardArt';
import type { TarotStackParamList } from '../navigation';
import { useTarotProgress } from '../state/useTarotProgress';

type Props = NativeStackScreenProps<TarotStackParamList, 'TarotHub'>;

export default function HubScreen({ navigation }: Props) {
  const { colors } = useTheme();
  const { levelsCompleted, levelsSkipped, tutorialsSeen, difficulty } = useTarotProgress();
  const { t } = useTranslation('tarot');
  const { t: tc } = useTranslation('common');

  function enterLevel(idx: number) {
    if (!tutorialsSeen.has('all')) navigation.navigate('TarotTutorial', { tutorialKey: 'all', pendingLevelIndex: idx });
    else navigation.navigate('TarotGame', { levelIndex: idx });
  }

  const resumeIdx = getResumeIndex(levelsCompleted, levelsSkipped);
  const difficultyProps = useHubDifficulty(difficulty, resumeIdx);

  return (
    <GameHubScreen
      onBack={() => navigation.goBack()}
      backAccessibilityLabel={tc('actions.backToLibrary')}
      accentColor={colors.gold}
      CardArt={TarotCardArt}
      name={t('meta.name')}
      tagline={t('hub.tagline')}
      difficulty={difficultyProps}
      playLabel={levelsCompleted.size === 0 ? tc('actions.play') : tc('actions.resume')}
      onPlay={() => enterLevel(resumeIdx)}
      levelsLabel={tc('actions.levels')}
      onLevels={() => navigation.navigate('TarotLevels')}
      howToPlayLabel={tc('actions.howToPlay')}
      onHowToPlay={() => navigation.navigate('TarotTutorial', { tutorialKey: 'all', pendingLevelIndex: null })}
    />
  );
}

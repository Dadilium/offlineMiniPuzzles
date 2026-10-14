import { darkPalette } from '../../theme/palettes';
import type { GameModule } from '../types';
import WordWheelCardArt from './CardArt';
import GameScreen from './screens/GameScreen';
import HubScreen from './screens/HubScreen';
import LevelListScreen from './screens/LevelListScreen';
import TutorialScreen from './screens/TutorialScreen';
import { useWordWheelProgress, WordWheelProgressProvider } from './state/useWordWheelProgress';

// Single entry point the rest of the app needs to know about for Word
// Wheel. Registered in src/games/registry.ts.
export const wordWheelGame: GameModule = {
  id: 'word-wheel',
  status: 'ready',
  // Read outside React's render tree (registry), so no useTheme(); accent
  // hues are identical across both palettes by design.
  accentColor: darkPalette.success,
  isNew: true,
  CardArt: WordWheelCardArt,
  Provider: WordWheelProgressProvider,
  screens: [
    { name: 'WordWheelHub', component: HubScreen },
    { name: 'WordWheelLevels', component: LevelListScreen },
    { name: 'WordWheelTutorial', component: TutorialScreen },
    // Swipe-back disabled: a drag on the wheel that starts near the left
    // edge would otherwise fight the native stack's edge-swipe gesture.
    { name: 'WordWheelGame', component: GameScreen, options: { gestureEnabled: false } },
  ],
  entryScreen: 'WordWheelHub',
  supportsDaily: true,
  useProgress: () => {
    const { levelsCompleted, resetAllProgress } = useWordWheelProgress();
    return { completed: levelsCompleted.size, reset: resetAllProgress };
  },
};

// `accentColor` lives outside the React tree (a static registry entry), so it
// can't call useTheme() -- gold is identical in both palettes.
import { darkPalette } from '../../theme/palettes';
import type { GameModule } from '../types';
import TarotCardArt from './CardArt';
import HubScreen from './screens/HubScreen';
import LevelListScreen from './screens/LevelListScreen';
import TutorialScreen from './screens/TutorialScreen';
import GameScreen from './screens/GameScreen';
import { TarotProgressProvider, useTarotProgress } from './state/useTarotProgress';

// Single entry point the rest of the app needs to know about for Tarot.
// Registered in src/games/registry.ts. No Daily Puzzle and no hints/skip:
// every finished deal (won or lost) completes its level.
export const tarotGame: GameModule = {
  id: 'tarot',
  status: 'ready',
  accentColor: darkPalette.gold,
  isNew: true,
  CardArt: TarotCardArt,
  Provider: TarotProgressProvider,
  screens: [
    { name: 'TarotHub', component: HubScreen },
    { name: 'TarotLevels', component: LevelListScreen },
    { name: 'TarotTutorial', component: TutorialScreen },
    { name: 'TarotGame', component: GameScreen },
  ],
  entryScreen: 'TarotHub',
  useProgress: () => {
    const { levelsCompleted, resetAllProgress } = useTarotProgress();
    return { completed: levelsCompleted.size, reset: resetAllProgress };
  },
};

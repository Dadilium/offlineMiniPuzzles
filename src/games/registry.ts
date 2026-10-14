import { kingsGame } from './kings';
import { matchingNumbersGame } from './matching-numbers';
import { blockFillGame } from './block-fill';
import { crossSumsGame } from './cross-sums';
import { colorSortGame } from './color-sort';
import { shikakuGame } from './shikaku';
import { findWordsGame } from './find-words';
import { arrowsGame } from './arrows';
import { tarotGame } from './tarot';
import { wordWheelGame } from './word-wheel';
import type { ComingSoonEntry, GameModule } from './types';

// Add new games here as they're built, e.g.:
//   import { newGame } from './new-game';
//   export const games: GameModule[] = [kingsGame, newGame];
export const games: GameModule[] = [
  tarotGame,
  wordWheelGame,
  arrowsGame,
  shikakuGame,
  findWordsGame,
  kingsGame,
  crossSumsGame,
  colorSortGame,
  matchingNumbersGame,
  blockFillGame,
];

export const comingSoon: ComingSoonEntry[] = [];

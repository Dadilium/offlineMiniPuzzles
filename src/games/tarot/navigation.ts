// This game's own slice of the root stack param list. Kept next to the game
// so the Tarot folder is fully self-contained; RootNavigator just unions it in.
// No Daily Puzzle for Tarot, so unlike the puzzle games there's no `daily` param.
export type TarotStackParamList = {
  TarotHub: undefined;
  TarotLevels: undefined;
  // pendingLevelIndex is null when the tutorial was opened from the hub's
  // "How to play" button -- finishing it returns to the hub.
  TarotTutorial: { tutorialKey: string; pendingLevelIndex: number | null };
  TarotGame: { levelIndex: number };
};

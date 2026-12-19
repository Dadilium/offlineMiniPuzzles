import type { RelayStackParamList } from '../games/relay/navigation';
import type { KingsStackParamList } from '../games/kings/navigation';
import type { MatchingNumbersStackParamList } from '../games/matching-numbers/navigation';
import type { BlockFillStackParamList } from '../games/block-fill/navigation';
import type { CrossSumsStackParamList } from '../games/cross-sums/navigation';
import type { ColorSortStackParamList } from '../games/color-sort/navigation';
import type { TentsAndTreesStackParamList } from '../games/tents-and-trees/navigation';
import type { ShikakuStackParamList } from '../games/shikaku/navigation';
import type { FindWordsStackParamList } from '../games/find-words/navigation';
import type { ArrowsStackParamList } from '../games/arrows/navigation';
import type { TarotStackParamList } from '../games/tarot/navigation';

// Root stack = Library + every game's screens merged in. Each game module
// declares its own param list (see games/relay/navigation.ts) which gets
// unioned in here so navigation stays type-safe app-wide.
export type RootStackParamList = {
  Library: undefined;
  Settings: undefined;
  GameProgress: undefined;
} & RelayStackParamList &
  KingsStackParamList &
  MatchingNumbersStackParamList &
  BlockFillStackParamList &
  CrossSumsStackParamList &
  ColorSortStackParamList &
  TentsAndTreesStackParamList &
  ShikakuStackParamList &
  FindWordsStackParamList &
  ArrowsStackParamList &
  TarotStackParamList;

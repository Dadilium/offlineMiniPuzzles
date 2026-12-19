import React from 'react';
import { View } from 'react-native';
import PlayingCard from './components/PlayingCard';
import type { Card } from './types';

const c = (id: string): Card => (id === 'X' ? { suit: 'X', rank: 0 } : { suit: id[0] as 'S', rank: Number(id.slice(1)) });

function CardRow({ ids, width = 46 }: { ids: string[]; width?: number }) {
  return (
    <View style={{ flex: 1, flexDirection: 'row', gap: 6, alignItems: 'center', justifyContent: 'center' }}>
      {ids.map((id) => (
        <PlayingCard key={id} card={c(id)} width={width} />
      ))}
    </View>
  );
}

// One combined tutorial, shown before the first deal -- gated on the shared
// 'all' key in tutorialsSeen. Title/desc text lives in locales/{en,fr}.json
// under `tutorial.all[i]`, resolved by TutorialScreen.
export const tutorialDiagrams: Record<string, Array<() => React.ReactElement>> = {
  all: [
    () => <CardRow ids={['T1', 'T21', 'X', 'H14', 'S12']} />,
    () => <CardRow ids={['T17', 'T20', 'S14', 'S13', 'D14']} />,
    () => <CardRow ids={['C3', 'D9', 'H12', 'S5', 'C7', 'T4']} width={40} />,
    () => <CardRow ids={['H7', 'T9', 'T15']} />,
    () => <CardRow ids={['S14', 'H13', 'D12', 'C11', 'T21']} />,
  ],
};

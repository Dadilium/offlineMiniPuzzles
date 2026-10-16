/**
 * Checks the persistence rules: bonus credit (once per board per word, a
 * hint every 10, replays can't farm), per-level board storage, `custom`
 * repair, and the persisted-level shape guard. Kept for future use per CLAUDE.md.
 *
 * Run with: npx tsx src/games/word-wheel/state/__scripts__/progressRules.check.ts
 */
import { initialPlayerState } from '../../engine';
import { createLevelForIndex } from '../../generation';
import type { WordWheelLevel } from '../../types';
import { isWordWheelLevel } from '../levelGuard';
import {
  creditBonusWord,
  DEFAULT_CUSTOM,
  playerStateFor,
  sanitizeCustom,
  withoutPlayerState,
  withPlayerState,
  type WordWheelCustom,
} from '../progressRules';

function assert(condition: boolean, message: string): void {
  if (!condition) throw new Error(`FAILED: ${message}`);
  console.log(`ok: ${message}`);
}

const level: WordWheelLevel = {
  language: 'en',
  letters: ['N', 'I', 'B', 'R', 'A'],
  rows: 3,
  cols: 5,
  slots: [
    { word: 'BRAIN', row: 0, col: 0, orientation: 'across' },
    { word: 'RAN', row: 0, col: 1, orientation: 'down' },
    { word: 'NAB', row: 0, col: 4, orientation: 'down' },
  ],
};

// --- bonus credit ------------------------------------------------------------
const first = creditBonusWord(DEFAULT_CUSTOM, '3', 'BARN');
assert(first.custom.lifetimeBonus === 1 && first.counted && first.hintsEarned === 0, 'a new bonus word counts once');
const again = creditBonusWord(first.custom, '3', 'BARN');
assert(again.custom === first.custom && !again.counted && again.hintsEarned === 0, 'the same word on the same board never counts twice (reported uncounted)');
assert(creditBonusWord(first.custom, '4', 'BARN').custom.lifetimeBonus === 2, 'the same word on another board counts');
assert(creditBonusWord(first.custom, 'daily:345', 'BARN').custom.lifetimeBonus === 2, 'dailies have their own board key');

let custom: WordWheelCustom = DEFAULT_CUSTOM;
let hints = 0;
for (let i = 0; i < 25; i++) {
  const result = creditBonusWord(custom, String(i), 'BARN');
  custom = result.custom;
  hints += result.hintsEarned;
}
assert(custom.lifetimeBonus === 25 && hints === 2, '25 bonus words -> 2 hints (at the 10th and 20th)');

// Replay: the board resets, the credit record doesn't.
const played = withPlayerState(first.custom, 3, { ...initialPlayerState(level), bonus: ['BARN'] });
const replayed = withoutPlayerState(played, 3);
assert(playerStateFor(replayed, level, 3).bonus.length === 0, 'resetting a level clears its board');
assert(creditBonusWord(replayed, '3', 'BARN').hintsEarned === 0 && replayed.creditedBonus['3'].includes('BARN'), 'a replayed board keeps its credit record (no farming)');

// --- per-level boards ------------------------------------------------------------
assert(playerStateFor(DEFAULT_CUSTOM, level, 0).wheel.join('') === 'NIBRA', 'an untouched level gets a fresh board');
const saved = withPlayerState(DEFAULT_CUSTOM, 0, { ...initialPlayerState(level), found: [1] });
assert(playerStateFor(saved, level, 0).found.join() === '1' && DEFAULT_CUSTOM.playerByLevel[0] === undefined, 'boards are stored per level, immutably');

// --- sanitize ------------------------------------------------------------------------
const repaired = sanitizeCustom(
  {
    playerByLevel: { 0: { found: [1, 99], bonus: [], revealed: [], wheel: ['X'] }, 7: { found: [0] } },
    lifetimeBonus: -3,
    creditedBonus: { 0: ['BARN', 4], junk: 'nope' },
  },
  { 0: level }
);
assert(repaired.playerByLevel[0].found.join() === '1', 'boards are repaired against their level');
assert(repaired.playerByLevel[7] === undefined, 'boards of levels that no longer exist are dropped');
assert(repaired.lifetimeBonus === 0, 'a corrupt lifetime count resets to 0');
assert(repaired.creditedBonus['0'].join() === 'BARN' && repaired.creditedBonus.junk === undefined, 'credit records keep only valid words');
assert(JSON.stringify(sanitizeCustom(null, {})) === JSON.stringify(DEFAULT_CUSTOM), 'missing custom -> defaults');

// --- level guard ------------------------------------------------------------------------
assert(isWordWheelLevel(level), 'a real level passes the guard');
const generated = createLevelForIndex(5, 70, 'fr', []);
assert('level' in generated && isWordWheelLevel(JSON.parse(JSON.stringify(generated.level))), 'a generated level survives a JSON round trip');
assert(!isWordWheelLevel({ ...level, language: 'de' }), 'unknown language rejected');
assert(!isWordWheelLevel({ ...level, slots: [{ word: 'BRAIN', row: 0, col: 0, orientation: 'diagonal' }] }), 'bad orientation rejected');
assert(!isWordWheelLevel({ ...level, slots: [] }) && !isWordWheelLevel(null), 'empty or missing level rejected');

console.log('\nall progress rule checks passed');

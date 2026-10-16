/**
 * Checks engine.ts: submit classification (target / bonus / already /
 * invalid / too short), hints (first hidden letter, completing words,
 * running out), word + hint interplay, shuffling, bonus->hint maths, state
 * repair, and full play-throughs of real generated levels. Kept for future
 * use per CLAUDE.md.
 *
 * Run with: npx tsx src/games/word-wheel/__scripts__/engine.check.ts
 */
import {
  bonusProgress,
  cellKey,
  hintsEarnedForBonus,
  initialPlayerState,
  isLevelComplete,
  revealHint,
  sanitizePlayerState,
  shuffleWheel,
  submitWord,
  visibleCells,
  type WordWheelPlayerState,
} from '../engine';
import { pillFeedbackKind } from '../feedback';
import { createLevelForIndex, mulberry32, slotCells, wordBankFor } from '../generation';
import type { WordWheelLevel } from '../types';

function assert(condition: boolean, message: string): void {
  if (!condition) throw new Error(`FAILED: ${message}`);
  console.log(`ok: ${message}`);
}

//   B R A I N
//   · A · · A
//   · N · · B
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
const valid = new Set(['BRAIN', 'RAN', 'NAB', 'BARN', 'BRAN', 'RAIN', 'BAR', 'ZEBRA']);
const fresh = initialPlayerState(level);
const submit = (state: WordWheelPlayerState, word: string) => submitWord(state, level, word, valid);

// --- submitWord ----------------------------------------------------------
const ran = submit(fresh, 'RAN');
assert(ran.outcome.kind === 'target' && ran.outcome.slotIndex === 1, 'grid word -> target with its slot');
assert(ran.state.found.join() === '1' && fresh.found.length === 0, 'target marks the slot found without mutating input');
assert(submit(ran.state, 'RAN').outcome.kind === 'already-found', 'same grid word again -> already-found');
const barn = submit(ran.state, 'BARN');
assert(barn.outcome.kind === 'bonus' && barn.state.bonus.join() === 'BARN', 'valid non-grid word -> bonus');
assert(submit(barn.state, 'BARN').outcome.kind === 'already-bonus', 'same bonus again -> already-bonus');
assert(submit(fresh, 'NIRBA').outcome.kind === 'invalid', 'spellable non-word -> invalid');
assert(submit(fresh, 'ZEBRA').outcome.kind === 'invalid', 'valid word the wheel cannot spell -> invalid');
assert(submit(fresh, 'BAA').outcome.kind === 'invalid', 'reusing a wheel letter -> invalid');
assert(submit(fresh, 'BA').outcome.kind === 'too-short' && submit(fresh, 'BA').state === fresh, 'under 3 letters -> too-short, state unchanged');

// --- win ------------------------------------------------------------------
const solved = ['BRAIN', 'RAN', 'NAB'].reduce((state, word) => submit(state, word).state, fresh);
assert(isLevelComplete(solved, level) && !isLevelComplete(ran.state, level), 'all grid words found -> complete');

// --- hints ------------------------------------------------------------------
const rng = mulberry32(7);
const hint = revealHint(fresh, level, rng);
assert(hint !== null, 'hint available on a fresh level');
if (hint) {
  const slotFirstCells = level.slots.map((slot) => cellKey(slotCells(slot)[0]));
  assert(slotFirstCells.includes(cellKey(hint.cell)), 'first hint on a word is its first letter');
  assert(hint.state.revealed.length === 1 && hint.completedSlots.length === 0, 'one cell revealed, nothing completed yet');
}

// Revealing "AN" under the found BRAIN's R completes RAN without typing it.
const afterBrain = submit(fresh, 'BRAIN').state;
const ranCells = slotCells(level.slots[1]).map(cellKey);
const almost: WordWheelPlayerState = { ...afterBrain, revealed: [ranCells[1]] };
const completing = revealHint({ ...almost }, { ...level, slots: [level.slots[0], level.slots[1]] }, () => 0);
assert(
  completing !== null && completing.completedSlots.join() === '1' && completing.state.found.join() === '0,1',
  'a hint filling the last hidden cell completes the word'
);

// Finding a word completes a crossing word already revealed by hints.
const nabCells = slotCells(level.slots[2]).map(cellKey);
const hinted: WordWheelPlayerState = { ...fresh, revealed: [nabCells[1], nabCells[2]] };
const viaBrain = submit(hinted, 'BRAIN');
assert(viaBrain.state.found.join() === '0,2', 'finding a word completes a crossing word whose other letters were hinted');

let state = fresh;
let hints = 0;
for (let result = revealHint(state, level, rng); result; result = revealHint(state, level, rng)) {
  state = result.state;
  hints++;
}
assert(isLevelComplete(state, level), 'hinting until none are left completes the level');
assert(hints === new Set(level.slots.flatMap((s) => slotCells(s).map(cellKey))).size, 'one hint per grid cell, never wasted on a visible one');
assert(revealHint(solved, level, rng) === null, 'no hint on a finished level');

// --- shuffle ------------------------------------------------------------------
const shuffleRng = mulberry32(3);
let wheel = [...level.letters];
for (let i = 0; i < 50; i++) {
  const next = shuffleWheel(wheel, shuffleRng);
  if (next.join('') === wheel.join('') || [...next].sort().join('') !== [...wheel].sort().join('')) {
    throw new Error('FAILED: shuffle must change the order and keep the letters');
  }
  wheel = next;
}
assert(true, 'shuffle always changes the order and keeps the same letters (50 runs)');
assert(shuffleWheel(['A', 'A', 'A'], shuffleRng).join('') === 'AAA', 'shuffle of identical letters is a no-op');
assert(shuffleWheel(['A', 'B'], () => 0).join('') === 'BA', 'two letters always swap');

// --- bonus -> hints ----------------------------------------------------------------
assert(hintsEarnedForBonus(9, 10) === 1 && hintsEarnedForBonus(10, 11) === 0, 'the 10th bonus word earns a hint');
assert(hintsEarnedForBonus(8, 21) === 2, 'crossing several thresholds earns several hints');
assert(bonusProgress(23) === 3, 'progress toward the next hint');

// --- sanitize ------------------------------------------------------------------
assert(JSON.stringify(sanitizePlayerState(null, level)) === JSON.stringify(fresh), 'garbage -> fresh state');
const repaired = sanitizePlayerState(
  { found: [2, 2, 9, -1, 'x', 0], bonus: ['BARN', 'BRAIN', 'ZEBRA', 'BARN'], revealed: ['0,1', '9,9', 3], wheel: ['A', 'B'] },
  level
);
assert(repaired.found.join() === '0,2', 'found: dedupes, drops out-of-range');
assert(repaired.bonus.join() === 'BARN', 'bonus: drops grid words, unspellable words, duplicates');
assert(repaired.revealed.join() === '0,1', 'revealed: drops cells outside the grid');
assert(repaired.wheel.join('') === level.letters.join(''), 'wheel: a non-permutation resets to the level letters');
const repeats = sanitizePlayerState({ bonus: ['BARN'], repeatBonus: ['BARN', 'BRAN', 'BARN'] }, level);
assert(repeats.repeatBonus.join() === 'BARN', 'repeatBonus: keeps only words that are in bonus, deduped');
const kept = sanitizePlayerState({ ...solved, wheel: ['A', 'B', 'I', 'N', 'R'] }, level);
assert(kept.wheel.join('') === 'ABINR' && kept.found.length === 3, 'a valid state survives sanitizing unchanged');

// --- pill feedback ------------------------------------------------------------------
assert(
  pillFeedbackKind(submit(fresh, 'RAN').outcome) === 'target' &&
    pillFeedbackKind(submit(fresh, 'BARN').outcome) === 'bonus' &&
    pillFeedbackKind(submit(ran.state, 'RAN').outcome) === 'already' &&
    pillFeedbackKind(submit(barn.state, 'BARN').outcome) === 'already' &&
    pillFeedbackKind(submit(fresh, 'NIRBA').outcome) === 'invalid' &&
    pillFeedbackKind(submit(fresh, 'BA').outcome) === 'dismiss',
  'every outcome maps to a pill reaction (too-short just fades)'
);

// --- full play-throughs on generated levels ----------------------------------------------
for (const language of ['en', 'fr'] as const) {
  const words = wordBankFor(language).valid;
  let levels = 0;
  for (const rating of [10, 50, 70, 95]) {
    for (let index = 0; index < 40; index++) {
      const result = createLevelForIndex(index, rating, language, []);
      if (!('level' in result)) throw new Error(`FAILED: generation failed for ${language} ${rating} #${index}`);
      const generated = result.level;
      let played = initialPlayerState(generated);
      for (const slot of generated.slots) {
        const { outcome, state: next } = submitWord(played, generated, slot.word, words);
        if (outcome.kind !== 'target' && outcome.kind !== 'already-found') {
          throw new Error(`FAILED: ${slot.word} not accepted as a target (${outcome.kind})`);
        }
        played = next;
      }
      if (!isLevelComplete(played, generated)) throw new Error(`FAILED: ${language} ${rating} #${index} not complete`);
      const allCells = new Set(generated.slots.flatMap((s) => slotCells(s).map(cellKey)));
      if (visibleCells(played, generated).size !== allCells.size) throw new Error('FAILED: solved grid not fully visible');
      levels++;
    }
  }
  assert(true, `[${language}] ${levels} generated levels solved by typing every grid word`);
}

console.log('\nall engine checks passed');

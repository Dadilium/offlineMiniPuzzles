/**
 * Checks generation end to end: the validator catches each broken-layout
 * case, generated levels pass it at every rating in both languages, levels
 * are deterministic per index, honour the recent-wheels history, respect the
 * tier's bounds/word count/min length, and the robust ladder + safe boards
 * hold up. Kept for future use per CLAUDE.md.
 *
 * Run with: npx tsx src/games/word-wheel/generation/__scripts__/generation.check.ts
 */
import type { WordWheelLevel } from '../../types';
import { difficultyParams } from '../difficulty';
import { createLevelForIndex, createLevelForIndexRobust } from '../levelSource';
import { canSpell, subWords } from '../letters';
import { areInflections } from '../related';
import { SAFE_BOARDS } from '../safeBoards';
import { levelIssues } from '../validate';
import { wordBankFor, type WordWheelLanguage } from '../wordbanks';

function assert(condition: boolean, message: string): void {
  if (!condition) throw new Error(`FAILED: ${message}`);
  console.log(`ok: ${message}`);
}

// --- letters -------------------------------------------------------------
assert(canSpell('BRAIN', 'BRAINY') && !canSpell('BRAN', 'BRAIY'), 'canSpell needs every letter on the wheel');
assert(canSpell('ALL', 'BALL') && !canSpell('ALL', 'BAL'), 'canSpell respects double letters');
const brainy = subWords('en', 'BRAINY', 3);
assert(brainy.includes('BRAIN') && brainy.includes('RAINY') && brainy.includes('BARN'), 'subWords finds BRAIN, RAINY, BARN in BRAINY');
assert(brainy.every((word) => canSpell(word, 'BRAINY') && word.length >= 3), 'subWords only returns spellable words');

// --- inflection pairs --------------------------------------------------------
assert(areInflections('CAR', 'CARS', 'en') && areInflections('CARS', 'CAR', 'en'), 'plural pair, either order');
assert(areInflections('BOX', 'BOXES', 'en') && areInflections('BAKE', 'BAKED', 'en') && areInflections('RAIN', 'RAINED', 'en'), 'EN -es / -d / -ed');
assert(areInflections('CITY', 'CITIES', 'en'), 'EN y -> ies plural');
assert(areInflections('PETIT', 'PETITE', 'fr') && areInflections('PETIT', 'PETITES', 'fr') && areInflections('JEU', 'JEUX', 'fr'), 'FR -e / -es / -x');
assert(!areInflections('CAR', 'CART', 'en') && !areInflections('BAR', 'BARN', 'en'), 'unrelated extensions are fine');
assert(!areInflections('CAR', 'CAR', 'en'), 'a word is not its own inflection');
assert(!areInflections('RAIN', 'BRAIN', 'en') && !areInflections('AIN', 'RAIN', 'en'), 'only suffixes count, never prefixes');

// --- validator ---------------------------------------------------------------
const good: WordWheelLevel = {
  language: 'en',
  letters: ['N', 'I', 'B', 'R', 'A'],
  rows: 4,
  cols: 5,
  slots: [
    { word: 'BRAIN', row: 0, col: 0, orientation: 'across' },
    { word: 'RAN', row: 0, col: 1, orientation: 'down' },
    { word: 'NAB', row: 0, col: 4, orientation: 'down' },
    { word: 'BAR', row: 3, col: 0, orientation: 'across' },
  ],
};
const withSlots = (slots: WordWheelLevel['slots'], extra: Partial<WordWheelLevel> = {}) => ({ ...good, slots, ...extra });
// BAR at row 3 floats free of the rest -- the connected fixture drops it.
const connected = withSlots(good.slots.slice(0, 3), { rows: 3 });
assert(levelIssues(connected).length === 0, `validator accepts a valid grid (${levelIssues(connected).join('; ')})`);
assert(levelIssues(good).includes('grid is not connected'), 'validator rejects a disconnected word');
assert(
  levelIssues(withSlots([...connected.slots, { word: 'BIN', row: 0, col: 0, orientation: 'across' }], { rows: 3 })).some((i) =>
    i.includes('clashes')
  ),
  'validator rejects clashing letters'
);
assert(
  levelIssues(withSlots([connected.slots[0], { word: 'RAN', row: 0, col: 1, orientation: 'down' }, { word: 'IN', row: 1, col: 2, orientation: 'down' }], { rows: 3 }))
    .some((i) => i.includes('stray')),
  'validator rejects parallel words touching side by side'
);
assert(
  levelIssues(withSlots(connected.slots, { rows: 3, letters: ['B', 'R', 'A', 'I'] })).some((i) => i.includes("can't be spelled")),
  "validator rejects words the wheel can't spell"
);

// --- generated levels ------------------------------------------------------------
const RATINGS = [0, 25, 39, 40, 55, 60, 75, 80, 100];
const LEVELS = 150;

for (const language of ['en', 'fr'] as WordWheelLanguage[]) {
  const targets = new Set(wordBankFor(language).targets);
  for (const rating of RATINGS) {
    const params = difficultyParams(rating);
    const problems: string[] = [];
    for (let index = 0; index < LEVELS; index++) {
      const result = createLevelForIndex(index, rating, language, []);
      if (!('level' in result)) {
        problems.push(`#${index}: generation failed`);
        continue;
      }
      const { level } = result;
      const issues = levelIssues(level);
      if (issues.length > 0) problems.push(`#${index}: ${issues.join('; ')}`);
      if (level.slots.length !== params.wordCount) problems.push(`#${index}: ${level.slots.length} words`);
      if (level.letters.length !== params.rootLength) problems.push(`#${index}: ${level.letters.length} letters`);
      if (level.rows > params.maxRows || level.cols > params.maxCols) problems.push(`#${index}: ${level.rows}x${level.cols}`);
      if (level.slots.some((s) => s.word.length < params.minWordLength || !targets.has(s.word))) {
        problems.push(`#${index}: a word is too short or not a target`);
      }
      const ring = level.letters.join('').repeat(2);
      const spelled = level.slots.find((s) => s.word.length === level.letters.length && ring.includes(s.word));
      if (spelled) problems.push(`#${index}: wheel spells ${spelled.word}`);
    }
    assert(problems.length === 0, `[${language}] rating ${rating}: ${LEVELS} levels valid ${problems.slice(0, 3).join(' | ')}`);
  }
}

// --- determinism + history -------------------------------------------------------
const first = createLevelForIndex(42, 70, 'en', []);
const again = createLevelForIndex(42, 70, 'en', []);
assert('level' in first && JSON.stringify(first) === JSON.stringify(again), 'same index + history -> identical level');
if ('level' in first) {
  const avoided = createLevelForIndex(42, 70, 'en', [first.fingerprint]);
  assert('level' in avoided && avoided.fingerprint !== first.fingerprint, 'a recent wheel is never served again');
}

// --- robust ladder + safe boards -----------------------------------------------------
for (const language of ['en', 'fr'] as WordWheelLanguage[]) {
  for (const [tier, board] of Object.entries(SAFE_BOARDS[language])) {
    assert(levelIssues(board).length === 0 && board.language === language, `[${language}] safe board ${tier} is valid`);
  }
  const robust = createLevelForIndexRobust(7, 90, language, []);
  assert(levelIssues(robust).length === 0 && robust.language === language, `[${language}] robust generation returns a valid level`);
}

console.log('\nall generation checks passed');

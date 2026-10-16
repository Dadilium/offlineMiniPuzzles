/**
 * Checks the codec and the generated dictionaries: round-trip packing,
 * targets ⊆ valid, charset/length, and spot checks that curation (blocklists,
 * French accent folding, lemma blocking) made it into the shipped lists.
 * Kept for future use per CLAUDE.md -- rerun after every `npm run wordlists -- build`.
 *
 * Run with: npx tsx src/games/word-wheel/generation/wordbanks/__scripts__/wordbanks.check.ts
 */
import { isPackableWord, packBank, packWords, unpackBank, unpackWords } from '../codec';
import { wordBankFor, type WordWheelLanguage } from '..';

function assert(condition: boolean, message: string): void {
  if (!condition) throw new Error(`FAILED: ${message}`);
  console.log(`ok: ${message}`);
}

function throws(fn: () => unknown): boolean {
  try {
    fn();
    return false;
  } catch {
    return true;
  }
}

// --- codec -------------------------------------------------------------
const sample = ['RAIN', 'BRAIN', 'BAR', 'BARN', 'RAINY', 'BIN', 'BAR'];
assert(
  JSON.stringify(packWords(sample)) === JSON.stringify({ 3: 'BARBIN', 4: 'BARNRAIN', 5: 'BRAINRAINY' }),
  'packWords buckets by length, sorts, dedupes'
);
assert(
  JSON.stringify(unpackWords(packWords(sample))) === JSON.stringify(['BAR', 'BIN', 'BARN', 'RAIN', 'BRAIN', 'RAINY']),
  'unpackWords round-trips'
);
assert(throws(() => packWords(['AB'])), 'packWords rejects words under 3 letters');
assert(throws(() => packWords(['ABCDEFGH'])), 'packWords rejects words over 7 letters');
assert(throws(() => packWords(['CAFÉ'])), 'packWords rejects non A-Z');
assert(throws(() => unpackWords({ 4: 'RAINBRA' })), 'unpackWords detects a corrupt bucket');
assert(throws(() => packBank(['BRAIN'], ['RAIN'])), 'packBank requires targets ⊆ valid');

const roundTrip = unpackBank(packBank(['BRAIN', 'RAIN'], ['BRAIN', 'RAIN', 'BRIN']));
assert(roundTrip.targets.join() === 'RAIN,BRAIN', 'unpackBank returns targets only in targets');
assert(roundTrip.valid.has('BRIN') && roundTrip.valid.has('BRAIN'), 'unpackBank valid = targets + extras');

// --- generated banks -----------------------------------------------------
function checkBank(language: WordWheelLanguage, minTargets: number, minValid: number): void {
  const started = Date.now();
  const bank = wordBankFor(language);
  const decodeMs = Date.now() - started;
  assert(bank.targets.length >= minTargets, `[${language}] ${bank.targets.length} targets (>= ${minTargets})`);
  assert(bank.valid.size >= minValid, `[${language}] ${bank.valid.size} valid words (>= ${minValid})`);
  assert(bank.targets.every(isPackableWord), `[${language}] every target is A-Z, 3-7 letters`);
  assert(bank.targets.every((word) => bank.valid.has(word)), `[${language}] targets ⊆ valid`);
  assert(new Set(bank.targets).size === bank.targets.length, `[${language}] no duplicate targets`);
  assert(wordBankFor(language) === bank, `[${language}] decoded once, then memoized`);
  console.log(`   [${language}] decode took ${decodeMs} ms`);
}

function expectWords(language: WordWheelLanguage, kind: 'target' | 'bonus' | 'rejected', words: string[]): void {
  const bank = wordBankFor(language);
  const targets = new Set(bank.targets);
  for (const word of words) {
    const actual = targets.has(word) ? 'target' : bank.valid.has(word) ? 'bonus' : 'rejected';
    assert(actual === kind, `[${language}] ${word} is ${kind}`);
  }
}

checkBank('en', 5000, 30000);
// SCOWL 20 words, plus SCOWL 35 words common in subtitles ("barn", "rainy", "kitten").
expectWords('en', 'target', ['BRAIN', 'RAINY', 'BARN', 'BINARY', 'KITTEN', 'BAR']);
// Real words with a crude meaning, or rare inflections: accepted, never in the grid.
expectWords('en', 'bonus', ['SNATCH', 'CRAP', 'SMUGGER', 'PIGGED']);
expectWords('en', 'rejected', ['FUCK', 'FUCKED', 'CUNT', 'CUMS', 'BRAINZZ']);

checkBank('fr', 6000, 45000);
// Accents fold: "été", "forêt", "cœur" are spelled ETE, FORET, COEUR on the wheel.
expectWords('fr', 'target', ['ETE', 'FORET', 'COEUR', 'MAISON', 'CHAT', 'CLUB']);
// Real words with a crude meaning, or English: accepted, never in the grid.
expectWords('fr', 'bonus', ['BAISER', 'PEDALE', 'WEB', 'IPSO']);
// English homographs whose French frequency is an artefact of English text
// in the source corpus: accepted, never in the grid. Clipped words stay in.
expectWords('fr', 'bonus', ['ARE', 'HAVE', 'SAME', 'MORE']);
expectWords('fr', 'target', ['VELO', 'PHOTO', 'BAR', 'CAR']);
// Blocked lemma covers its conjugations; prefixes/symbols aren't words.
expectWords('fr', 'rejected', ['ENCULER', 'ENCULEZ', 'MERDE', 'WWW', 'PPM']);
// "fous" comes from both "foutre" (blocked) and "fou" (fine): it survives the
// hard block, but its crude meaning still keeps it out of the grid.
expectWords('fr', 'bonus', ['FOUS']);

console.log('\nall word bank checks passed');

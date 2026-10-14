import { wordBankFor, type WordWheelLanguage } from './wordbanks';

const A = 'A'.charCodeAt(0);

/** Bit i set = letter i of A-Z appears at least once. */
export function letterMask(word: string): number {
  let mask = 0;
  for (let i = 0; i < word.length; i++) mask |= 1 << (word.charCodeAt(i) - A);
  return mask;
}

export function letterCounts(word: string): Uint8Array {
  const counts = new Uint8Array(26);
  for (let i = 0; i < word.length; i++) counts[word.charCodeAt(i) - A]++;
  return counts;
}

/** True when `word` can be spelled from `letters` using each one at most once. Pure. */
export function canSpell(word: string, letters: string): boolean {
  const available = letterCounts(letters);
  for (let i = 0; i < word.length; i++) {
    const index = word.charCodeAt(i) - A;
    if (available[index] === 0) return false;
    available[index]--;
  }
  return true;
}

interface TargetIndex {
  words: readonly string[];
  masks: Int32Array;
  /** Targets of each length -- the root-word pools. */
  byLength: ReadonlyMap<number, readonly string[]>;
}

// Built once per language and kept, like the decoded bank it reads from.
const indices = new Map<WordWheelLanguage, TargetIndex>();

function targetIndexFor(language: WordWheelLanguage): TargetIndex {
  const cached = indices.get(language);
  if (cached) return cached;
  const words = wordBankFor(language).targets;
  const byLength = new Map<number, string[]>();
  for (const word of words) {
    const bucket = byLength.get(word.length);
    if (bucket) bucket.push(word);
    else byLength.set(word.length, [word]);
  }
  const index = { words, masks: Int32Array.from(words, letterMask), byLength };
  indices.set(language, index);
  return index;
}

export function rootPool(language: WordWheelLanguage, length: number): readonly string[] {
  return targetIndexFor(language).byLength.get(length) ?? [];
}

/**
 * Every grid-eligible word (root included) spellable from `root`'s letters
 * with at least `minLength` letters. The 26-bit mask rejects almost every
 * word in one AND before the per-letter count check runs, so a full scan of
 * ~10k targets stays well under a millisecond.
 */
export function subWords(language: WordWheelLanguage, root: string, minLength: number): string[] {
  const { words, masks } = targetIndexFor(language);
  const rootMask = letterMask(root);
  const out: string[] = [];
  for (let i = 0; i < words.length; i++) {
    const word = words[i];
    if (word.length < minLength || word.length > root.length) continue;
    if ((masks[i] & ~rootMask) !== 0) continue;
    if (canSpell(word, root)) out.push(word);
  }
  return out;
}

// Compact on-disk format for Word Wheel's dictionaries, shared by the
// build tool (tools/wordlists, which packs) and the game (which unpacks).
// Zero imports on purpose: the tool runs under plain Node, outside the RN
// runtime.
//
// Every word is uppercase A-Z, so a length bucket can be one long string
// with no separators: bucket 4 = "ABLEACHEACID..." is sliced every 4 chars.
// That's ~1 byte per letter, the smallest plain-JS form that still needs no
// decompression step at runtime.

export const MIN_WORD_LENGTH = 3;
/** The wheel never holds more than 7 letters, so no longer word is ever playable. */
export const MAX_WORD_LENGTH = 7;

const WORD_PATTERN = /^[A-Z]+$/;

/** Length -> concatenated, alphabetically sorted words of that length. */
export type PackedWords = Readonly<Record<number, string>>;

export interface PackedWordBank {
  version: 1;
  /** Common words the generator may put in the grid. */
  targets: PackedWords;
  /** Valid words that are NOT targets -- only ever accepted as bonus words.
   * Stored apart so targets aren't written twice. */
  extras: PackedWords;
}

export interface WordBank {
  /** Grid candidates, sorted by length then alphabetically. */
  targets: readonly string[];
  /** Every word the player may submit (targets + extras). */
  valid: ReadonlySet<string>;
}

export function isPackableWord(word: string): boolean {
  return word.length >= MIN_WORD_LENGTH && word.length <= MAX_WORD_LENGTH && WORD_PATTERN.test(word);
}

/** Buckets, dedupes and sorts `words`. Throws on anything unpackable --
 * the build tool must filter first, never ship a silently-dropped word. */
export function packWords(words: Iterable<string>): PackedWords {
  const buckets = new Map<number, Set<string>>();
  for (const word of words) {
    if (!isPackableWord(word)) throw new Error(`packWords: unpackable word "${word}"`);
    const bucket = buckets.get(word.length) ?? new Set<string>();
    bucket.add(word);
    buckets.set(word.length, bucket);
  }
  const packed: Record<number, string> = {};
  [...buckets.keys()]
    .sort((a, b) => a - b)
    .forEach((length) => {
      packed[length] = [...(buckets.get(length) as Set<string>)].sort().join('');
    });
  return packed;
}

export function unpackWords(packed: PackedWords): string[] {
  return Object.keys(packed)
    .map(Number)
    .sort((a, b) => a - b)
    .flatMap((length) => {
      const joined = packed[length];
      if (joined.length % length !== 0) throw new Error(`unpackWords: bucket ${length} is corrupt`);
      const out: string[] = [];
      for (let i = 0; i < joined.length; i += length) out.push(joined.slice(i, i + length));
      return out;
    });
}

export function packBank(targets: Iterable<string>, valid: Iterable<string>): PackedWordBank {
  const targetSet = new Set(targets);
  const validSet = new Set(valid);
  for (const word of targetSet) {
    if (!validSet.has(word)) throw new Error(`packBank: target "${word}" is not in the valid list`);
  }
  return {
    version: 1,
    targets: packWords(targetSet),
    extras: packWords([...validSet].filter((word) => !targetSet.has(word))),
  };
}

export function unpackBank(packed: PackedWordBank): WordBank {
  const targets = unpackWords(packed.targets);
  return { targets, valid: new Set([...targets, ...unpackWords(packed.extras)]) };
}

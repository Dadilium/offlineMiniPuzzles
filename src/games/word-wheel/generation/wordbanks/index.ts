import { unpackBank, type PackedWordBank, type WordBank } from './codec';
import { EN_PACKED_BANK } from './en.generated';
import { FR_PACKED_BANK } from './fr.generated';

export type { WordBank } from './codec';
export { MAX_WORD_LENGTH, MIN_WORD_LENGTH } from './codec';

export type WordWheelLanguage = 'en' | 'fr';

const PACKED: Record<WordWheelLanguage, PackedWordBank> = {
  en: EN_PACKED_BANK,
  fr: FR_PACKED_BANK,
};

// Decoded on first use and kept: the packed strings never change at
// runtime, and a language the player never uses is never decoded.
const decoded = new Map<WordWheelLanguage, WordBank>();

/** Grid candidates + accepted words for `language`. Every word is uppercase
 * A-Z with accents folded (see tools/wordlists). */
export function wordBankFor(language: WordWheelLanguage): WordBank {
  const cached = decoded.get(language);
  if (cached) return cached;
  const bank = unpackBank(PACKED[language]);
  decoded.set(language, bank);
  return bank;
}

import type { WordWheelLanguage } from './wordbanks';

/**
 * Endings that turn a word into a mere inflection of itself -- plural,
 * gender, simple past. A grid holding both forms ("CAR" and "CARS") feels
 * like one word found twice, so only one of them may be a grid word; the
 * other is still accepted as a bonus word.
 */
const INFLECTION_ENDINGS: Readonly<Record<WordWheelLanguage, readonly string[]>> = {
  en: ['S', 'ES', 'D', 'ED'],
  fr: ['S', 'X', 'E', 'ES'],
};

/** True when one word is the other plus an inflection ending (either order). Pure. */
export function areInflections(a: string, b: string, language: WordWheelLanguage): boolean {
  if (a === b) return false;
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  if (!long.startsWith(short)) return englishYPlural(short, long, language);
  return INFLECTION_ENDINGS[language].includes(long.slice(short.length));
}

/** CITY / CITIES: the Y -> IES plural doesn't keep the singular as a prefix. */
function englishYPlural(short: string, long: string, language: WordWheelLanguage): boolean {
  return language === 'en' && short.endsWith('Y') && long === `${short.slice(0, -1)}IES`;
}

/** True when `word` is an inflection of none of `chosen`. */
export function isDistinctFrom(word: string, chosen: readonly string[], language: WordWheelLanguage): boolean {
  return !chosen.some((other) => areInflections(word, other, language));
}

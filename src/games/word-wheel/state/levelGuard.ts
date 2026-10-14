import type { WordWheelLevel, WordSlot } from '../types';

const isString = (value: unknown): value is string => typeof value === 'string';

function isSlot(value: unknown): value is WordSlot {
  const slot = value as WordSlot | null;
  return (
    !!slot &&
    isString(slot.word) &&
    Number.isInteger(slot.row) &&
    Number.isInteger(slot.col) &&
    (slot.orientation === 'across' || slot.orientation === 'down')
  );
}

/**
 * Shape check for a persisted level. Deliberately structural only (no
 * crossword-rule validation): it runs on every saved level at app start, and
 * levels are only ever written by the generator, whose output
 * `generation.check.ts` validates in full. Pure.
 */
export function isWordWheelLevel(value: unknown): value is WordWheelLevel {
  const level = value as WordWheelLevel | null;
  return (
    !!level &&
    (level.language === 'en' || level.language === 'fr') &&
    Array.isArray(level.letters) &&
    level.letters.length > 0 &&
    level.letters.every(isString) &&
    Number.isInteger(level.rows) &&
    Number.isInteger(level.cols) &&
    Array.isArray(level.slots) &&
    level.slots.length > 0 &&
    level.slots.every(isSlot)
  );
}

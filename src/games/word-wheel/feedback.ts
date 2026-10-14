import type { SubmitOutcome } from './engine';

/** How the word pill reacts to a release. */
export type PillFeedbackKind = 'target' | 'bonus' | 'already' | 'invalid' | 'dismiss';

/** Pure: engine outcome -> pill reaction. Both "already" outcomes look the
 * same to the player; a too-short release isn't a guess, so it just fades. */
export function pillFeedbackKind(outcome: SubmitOutcome): PillFeedbackKind {
  switch (outcome.kind) {
    case 'target':
      return 'target';
    case 'bonus':
      return 'bonus';
    case 'already-found':
    case 'already-bonus':
      return 'already';
    case 'invalid':
      return 'invalid';
    case 'too-short':
      return 'dismiss';
  }
}

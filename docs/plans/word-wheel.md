# Word Wheel (Wordscapes-style)

**Status:** planned (2026-10-14), not started
**Game id:** `word-wheel` (working name, avoids the "Wordscapes" trademark)

## The game
- A wheel holds 4-7 letters. The player drags across letters to spell a word. A line follows the finger and connects the selected letters.
- A crossword grid shows empty slots for the target words. When a drag spells a target word, its letters fly from the word pill into the grid.
- Valid words that aren't in the grid count as **bonus words** (counter + list).
- The level is solved when every grid word is found.

## Decisions (recommended defaults, see Open questions)
- **Generation on-device, seeded.** It follows the same pattern as the other games (`levelSource.ts`, `createDailyLevel`, `safeBoards`), so the daily puzzle works out of the box.
- **Two word lists per language:**
  - `targets`: common, family-friendly words, 3-7 letters, ~6-10k. Only these go in the grid.
  - `valid`: a larger list (~50-80k words) used only to accept bonus words, with profanity filtered out.
- **French:** accents are stripped everywhere (wheel, grid, matching), following the usual crossword convention. An accented É on the wheel next to an E would be confusing.
- **No easy fallback:** if a layout can't fit the tier's word count, the generator picks a new seed at the same tier. It never drops words to make the level fit.

## Generation (pure, `generation/`)
1. **Root word:** a seeded pick from `targets`, with its length set by the tier.
2. **Candidates:** every `targets` word whose letters fit inside the root's letter counts. A 26-count vector check makes this cheap.
3. **Selection:** the root word plus K other words, with a mix of lengths.
4. **Crossword layout:**
   - Greedy placement with backtracking: start from the longest word, then cross the others on shared letters.
   - Rules: no side-by-side touching, no accidental words, and the grid must be fully connected.
   - The grid must fit within the tier's max cols/rows for portrait.
   - Try N attempts and keep the most compact layout.
5. **Bonus set:** the `valid` words formable from the root, minus the targets. It's computed when the level loads, not stored.
6. **Fingerprint:** the sorted letters plus the sorted targets, to avoid repeats.

| Tier | Wheel letters | Grid words | Min word len | Max grid |
|---|---|---|---|---|
| Easy | 4-5 | 3-5 | 3 | 7x7 |
| Medium | 5-6 | 5-7 | 3 | 8x8 |
| Hard | 6-7 | 7-10 | 3 | 9x10 |
| Expert | 7 | 10-14 | 4 | 10x11 |

The numbers will be tuned with `generation/__scripts__/sweep.ts`.

## Engine (pure, `engine.ts`)
- `submitWord(state, level, word)` returns `'target' | 'bonus' | 'already' | 'invalid'` plus the next state.
- `revealHint(state, level, rng)` reveals one random unrevealed cell of an unfound word. Words completed by reveals count as found.
- `shuffleWheel(order, rng)` always returns a different order.
- `isLevelComplete`
- Player state: `foundTargets`, `foundBonus`, `revealedCells`, `wheelOrder`, persisted through `createProgressStore`.

## UI (`components/`)
- **LetterWheel**
  - Gesture: RNGH `Gesture.Pan` plus Reanimated, so the gesture runs on the UI thread and no ScrollView steals the touch.
  - Hit-test radius is ~75% of each letter disc.
  - Dragging back onto the previous letter removes it.
  - Each new letter gets a scale spring, a haptic tick and the `tap` sound.
  - The line is an SVG polyline through the selected letter centers, plus a live segment to the finger.
- **WordPill**
  - Shows the letters as they're built.
  - On release:
    - target: letters fly to the grid
    - bonus: the pill flies to the bonus button and its counter bumps
    - already found: the matching grid word pulses
    - invalid: shake + `error` sound
- **CrosswordGrid**
  - Absolutely positioned cells, auto-sized to the space available.
  - Found-word animation: letters measured at the pill fly with a stagger to their cells, then each cell pops with a spring + the `match` sound.
- **Side buttons:**
  - Shuffle: letters rotate around the circle to their new spots.
  - Hint: rewarded, through `useHintGate`.
  - Bonus words: opens a list modal.
- **Win:** uses the existing `WinOverlay` + confetti. The last word's fly-in finishes before the overlay shows.
- **Visuals:** app theme tokens and a soft per-tier gradient (decided).

## Wiring (same as every game)
- `index.tsx`, `CardArt`, `navigation.ts`, Hub/LevelList/Game/Tutorial screens, `locales/en.json` + `fr.json`, `supportsDaily`, `isNew`, plus the registry entry.
- Ads: interstitial at level start, rewarded hint, rewarded skip. Same hooks as Find Words.

## Tooling
- `tools/wordlists/` is a CLI that builds `wordbanks/{en,fr}.{targets,valid}.ts` from the source lists. It filters by length/charset, strips accents, applies a profanity blocklist, and dedupes.
- Sources:
  - EN: SCOWL (permissive license) cross-checked against a frequency list.
  - FR: Lexique 3 (CC BY-SA, needs attribution).
  - The lists are packed as length-bucketed strings to keep the bundle small (~300-500 KB per language).

## Checks (`__scripts__/`)
- `engine.check.ts`: submit/bonus/already/reveal/shuffle edge cases.
- `generation/__scripts__/sweep.ts`, per tier:
  - generation time
  - layout size
  - word counts
  - share of reseeds
  - no repeats over 500 levels
- Add the game to `src/daily/__scripts__/dailyDeterminism.check.ts`.

## Build order
1. Word-list tool + banks
2. Generator + sweep
3. Engine + checks
4. LetterWheel (gesture + line)
5. Grid + fly-in animation
6. Screens, i18n, ads, daily
7. Tutorial + CardArt

## Native build
None needed. Gesture handler, Reanimated, SVG and haptics are already in the binary, so this can ship by OTA.

## Resolved (2026-10-14)
- Name: **Word Wheel** / FR **Roue des mots**.
- FR: accents stripped everywhere.
- Bonus words: +1 hint per 10 bonus words (needs a `hintWallet` grant).
- Visuals: soft theme gradient, no photos.

## Open questions
1. `valid` dictionary size: the default is to cap it at 3-7 letters (the wheel max). That's ~40-60k words/lang, ~250-400 KB raw, ~100 KB over OTA once compressed.

# Puzzle Den

A single-codebase Expo (React Native + TypeScript) app collecting small, self-contained logic puzzle games. Runs on iOS, Android, and web from one codebase.

## Games

- **Kings** — Region logic puzzle. Place exactly one king per row, column, and region so that no two kings touch, even diagonally.
- **Matching Numbers** — Sum-to-10 line match. Clear the board by connecting pairs of equal or sum-to-10 numbers with a straight or single-bend line through empty cells.
- **Block Fill** — Drag-a-path fill puzzle. Drag through every fillable cell on the board to color it all in; rewind your path anytime by touching an earlier point on the trail.
- **Cross Sums** — Keep/exclude puzzle. Toggle cells between kept and excluded on a pre-filled numeric grid until every row and column sums to its target.
- **Color Sort** — Pour & sort puzzle. Pour colors between tubes, matching color onto matching color (or into an empty tube), until every color lands in one tube of its own.
- **Shikaku** — Rectangle-division puzzle. Divide the grid into rectangles, each containing exactly one numbered clue equal to its area.
- **Tarot** — French Tarot card game. Bid, take the chien and play out a 4-player deal against three computer opponents whose strength follows the difficulty tier.
- **Find Words** — Word search. Drag across letters to find every listed word, horizontally, vertically, diagonally and (at higher levels) backwards.
- **Arrows** — Launch-order puzzle. Tap arrows to send them flying the way they point and clear the board without crashing into the others, within 3 hearts.

Every game ships in English and French (`src/i18n`, per-game `locales/en.json` + `locales/fr.json`); language is detected from the device locale and can be overridden from Settings.

The Library screen's Settings tab also lets players switch language, see the app version, and reset a specific game's saved progress.

## Running it

```
npm install
npx expo start
```

Then press `i` for iOS simulator, `a` for Android emulator, `w` for web, or scan the QR code with Expo Go on your phone.

- `npm run typecheck` — `tsc --noEmit` over `src/`.
- `npm run typecheck:tools` — `tsc --noEmit` over `tools/`.
- `npm run i18n:check` — verifies every namespace has matching keys across `en`/`fr`.
Every game generates its levels procedurally at runtime -- there are no hand-authored level files.

## Structure

Each game is fully self-contained under `src/games/<id>/` (pure `engine.ts` game logic, its own screens, navigation, and progress state), and registered in `src/games/registry.ts`. The Library screen, Settings, navigation shell, and shared theme are game-agnostic.

```
src/
  theme/            shared design tokens (colors, fonts, spacing)
  components/       app-shell UI shared by all games
  navigation/        RootNavigator merges "Library" + Settings + every game's screens
  i18n/              i18next setup, language detection/persistence, locales/common
  screens/
    LibraryScreen.tsx        the game-picker home screen
    SettingsScreen.tsx       language, app version, entry to Game Progress
    GameProgressScreen.tsx   per-game "levels completed" + reset progress
  games/
    types.ts          the GameModule contract every game exports (incl. optional useProgress for Settings)
    registry.ts        <-- add new games here
    <game-id>/         engine.ts, screens/, state/, locales/, tutorialContent.tsx, index.tsx

tools/
  generation-bench/  level-generation timing benchmark for every game
  i18n-check/        the script behind `npm run i18n:check`

workflows/           agent workflow scripts
output/              generated output from workflow runs
```

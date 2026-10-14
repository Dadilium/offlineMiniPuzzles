import { Platform } from 'react-native';
import { SOUNDS, SOUND_IDS, type SoundId } from './soundCatalog';
import { decidePlay, INITIAL_VOICE_STATE, type VoiceState } from './soundScheduling';

// A static `import` throws at bundle-evaluation time if the native module
// isn't linked into the running binary -- and an OTA update can reach an
// older binary that predates expo-audio. Same guard as
// reminders/notifications.ts: degrade to "no sound" instead of crashing.
let Audio: typeof import('expo-audio') | null;
try {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  Audio = require('expo-audio');
} catch {
  Audio = null;
}

type Player = import('expo-audio').AudioPlayer;

let enabled = false;
/** Number of full-screen ads currently on screen -- sounds stay silent while > 0. */
let adHolds = 0;
let players: Partial<Record<SoundId, Player[]>> = {};
const voiceStates: Partial<Record<SoundId, VoiceState>> = {};
let initPromise: Promise<void> | null = null;

export function soundsAvailable(): boolean {
  return Audio !== null && Platform.OS !== 'web';
}

/**
 * Configures the audio session once and preloads every sound, so the first
 * tap of a session isn't delayed by decoding. Sound effects:
 * - respect the iOS silent switch (`playsInSilentMode: false`),
 * - mix with the player's own music/podcast instead of pausing it.
 */
function init(): Promise<void> {
  if (initPromise) return initPromise;
  initPromise = (async () => {
    if (!Audio || !soundsAvailable()) return;
    try {
      await Audio.setAudioModeAsync({
        playsInSilentMode: false,
        interruptionMode: 'mixWithOthers',
        shouldPlayInBackground: false,
        allowsRecording: false,
      });
      const audio = Audio;
      // `keepAudioSessionActive`: by default each player deactivates the
      // app-wide AVAudioSession ~100ms after it finishes. Full-screen video
      // ads play through that same session, so a sound ending as an ad
      // starts would cut the session out from under the ad's video -- it
      // stalls, and its close button never becomes usable. The session is
      // `.ambient`, so leaving it active never interrupts other apps' audio.
      players = Object.fromEntries(
        SOUND_IDS.map((id) => [
          id,
          Array.from({ length: SOUNDS[id].voices }, () => audio.createAudioPlayer(SOUNDS[id].source, { keepAudioSessionActive: true })),
        ])
      );
    } catch {
      players = {};
    }
  })();
  return initPromise;
}

/** Driven by `SoundProvider` from the player's Settings choice. */
export function setSoundsEnabled(value: boolean): void {
  enabled = value;
  if (value) void init();
}

/**
 * Silences every effect while a full-screen ad is up, so nothing touches the
 * audio session the ad is playing through. Returns the release function --
 * see `useHoldSoundsWhile`.
 */
export function holdSoundsForAd(): () => void {
  adHolds += 1;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    adHolds -= 1;
  };
}

/** Fire-and-forget: safe to call from any handler, never throws. */
export function playSound(id: SoundId): void {
  if (!enabled || adHolds > 0) return;
  const pool = players[id];
  if (!pool || pool.length === 0) return;

  const decision = decidePlay(voiceStates[id] ?? INITIAL_VOICE_STATE, Date.now(), pool.length, SOUNDS[id].minGapMs);
  if (!decision.play) return;
  voiceStates[id] = decision.next;

  const player = pool[decision.voice];
  try {
    // Rewind first: a player that already finished stays parked at its end.
    void player.seekTo(0).catch(() => {});
    player.play();
  } catch {
    // A failed effect must never interrupt gameplay.
  }
}

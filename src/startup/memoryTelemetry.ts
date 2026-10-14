import * as Sentry from '@sentry/react-native';

/**
 * Diagnostic for the long-session OOM crashes (Hermes `GCBase::oom` with
 * ENOMEM while the device still had >1 GB free): samples the Hermes heap once
 * a minute and keeps it on the Sentry scope, which is synced to the native
 * SDK -- so a native OOM crash report carries the JS heap trend that led up
 * to it. A heap that climbs points at a JS-side leak; a flat heap means the
 * growth is native (views/SVG, replay buffering, ads).
 *
 * Pure JS (no native module), so it's safe to ship over OTA to any binary.
 */

const SAMPLE_INTERVAL_MS = 60_000;
/** One history point every 5 samples, capped -- ~3h of trend in a small context. */
const HISTORY_EVERY = 5;
const MAX_HISTORY = 36;

export interface HeapSample {
  minute: number;
  heapMb: number;
  allocatedMb: number;
  vaMb: number | null;
}

interface MemoryState {
  latest: HeapSample | null;
  peakHeapMb: number;
  history: HeapSample[];
}

type HermesStats = Partial<Record<'js_heapSize' | 'js_allocatedBytes' | 'js_vaSize', number>>;

declare const HermesInternal: { getInstrumentedStats?: () => HermesStats } | undefined;

const toMb = (bytes: number): number => Math.round((bytes / (1024 * 1024)) * 10) / 10;

export function sampleFromStats(stats: HermesStats, minute: number): HeapSample | null {
  if (typeof stats.js_heapSize !== 'number' || typeof stats.js_allocatedBytes !== 'number') return null;
  return {
    minute,
    heapMb: toMb(stats.js_heapSize),
    allocatedMb: toMb(stats.js_allocatedBytes),
    vaMb: typeof stats.js_vaSize === 'number' ? toMb(stats.js_vaSize) : null,
  };
}

export function nextMemoryState(prev: MemoryState, sample: HeapSample, sampleIndex: number): MemoryState {
  const history = sampleIndex % HISTORY_EVERY === 0 ? [...prev.history, sample].slice(-MAX_HISTORY) : prev.history;
  return { latest: sample, peakHeapMb: Math.max(prev.peakHeapMb, sample.heapMb), history };
}

function readHermesStats(): HermesStats | null {
  try {
    return typeof HermesInternal !== 'undefined' && HermesInternal?.getInstrumentedStats ? HermesInternal.getInstrumentedStats() : null;
  } catch {
    return null;
  }
}

/** Starts sampling; returns a stop function. A no-op off Hermes. */
export function startMemoryTelemetry(): () => void {
  if (!readHermesStats()) return () => {};
  let state: MemoryState = { latest: null, peakHeapMb: 0, history: [] };
  let sampleIndex = 0;

  const tick = () => {
    const stats = readHermesStats();
    const sample = stats && sampleFromStats(stats, sampleIndex);
    if (!sample) return;
    state = nextMemoryState(state, sample, sampleIndex);
    sampleIndex++;
    Sentry.setContext('js_memory', {
      session_minutes: sample.minute,
      heap_mb: sample.heapMb,
      allocated_mb: sample.allocatedMb,
      va_mb: sample.vaMb,
      peak_heap_mb: state.peakHeapMb,
      history: state.history.map((h) => `${h.minute}m:${h.heapMb}/${h.allocatedMb}`).join(' '),
    });
  };

  tick();
  const timer = setInterval(tick, SAMPLE_INTERVAL_MS);
  return () => clearInterval(timer);
}

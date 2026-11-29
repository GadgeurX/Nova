/**
 * Nova: client-side end-of-speech detection from microphone energy (RMS levels, 0..1).
 *
 * Pure state machine, fed by a level sampler (WebAudio AnalyserNode on web). It reports
 * `speech_start` once the level stays above the speech threshold for `startHoldMs`, then
 * `end_of_speech` once the level stays below it for `silenceMs` after at least `minSpeechMs` of
 * speech. The threshold adapts to the room: it is a multiple of a slowly tracked noise floor, never
 * below `minThreshold`. Each detector instance reports one utterance; create a new one per capture.
 */
export type EnergyEndpointEvent = 'speech_start' | 'end_of_speech';

export type EnergyEndpointOptions = Readonly<{
  silenceMs: number;
  startHoldMs?: number;
  minSpeechMs?: number;
  minThreshold?: number;
  noiseFactor?: number;
  initialNoiseFloor?: number;
}>;

export type EnergyEndpointDetector = Readonly<{
  observe: (level: number, nowMs: number) => EnergyEndpointEvent | null;
  isSpeaking: () => boolean;
  threshold: () => number;
}>;

export const NOVA_DEFAULT_SILENCE_MS = 800;

export function clampNovaSilenceMs(raw: unknown): number {
  const n = typeof raw === 'number' && Number.isFinite(raw) ? Math.floor(raw) : NOVA_DEFAULT_SILENCE_MS;
  return Math.max(200, Math.min(5000, n));
}

export function createEnergyEndpointDetector(opts: EnergyEndpointOptions): EnergyEndpointDetector {
  const silenceMs = clampNovaSilenceMs(opts.silenceMs);
  const startHoldMs = Math.max(0, opts.startHoldMs ?? 120);
  const minSpeechMs = Math.max(0, opts.minSpeechMs ?? 250);
  const minThreshold = opts.minThreshold ?? 0.012;
  const noiseFactor = opts.noiseFactor ?? 3;

  let noiseFloor = opts.initialNoiseFloor ?? 0.004;
  let phase: 'waiting' | 'speaking' | 'done' = 'waiting';
  let aboveSince: number | null = null;
  let speechStartedAt = 0;
  let lastVoiceAt = 0;

  const threshold = () => Math.max(minThreshold, noiseFloor * noiseFactor);

  const observe = (rawLevel: number, nowMs: number): EnergyEndpointEvent | null => {
    if (phase === 'done') return null;
    const level = Number.isFinite(rawLevel) && rawLevel > 0 ? rawLevel : 0;
    const speechThreshold = threshold();

    if (phase === 'waiting') {
      if (level >= speechThreshold) {
        if (aboveSince === null) aboveSince = nowMs;
        if (nowMs - aboveSince >= startHoldMs) {
          phase = 'speaking';
          speechStartedAt = aboveSince;
          lastVoiceAt = nowMs;
          return 'speech_start';
        }
        return null;
      }
      aboveSince = null;
      // Track the room noise only while nobody speaks, slowly, so speech never raises the floor.
      noiseFloor = noiseFloor * 0.95 + level * 0.05;
      return null;
    }

    // Hysteresis: once speaking, a softer level still counts as voice (word tails, breaths).
    if (level >= speechThreshold * 0.6) {
      lastVoiceAt = nowMs;
      return null;
    }
    if (nowMs - lastVoiceAt < silenceMs) return null;
    if (lastVoiceAt - speechStartedAt >= minSpeechMs) {
      phase = 'done';
      return 'end_of_speech';
    }
    // Too short to be speech (a click, a cough): wait for a real utterance again.
    phase = 'waiting';
    aboveSince = null;
    return null;
  };

  return {
    observe,
    isSpeaking: () => phase === 'speaking',
    threshold,
  };
}

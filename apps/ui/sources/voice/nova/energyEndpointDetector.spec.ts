import { describe, expect, it } from 'vitest';

import { clampNovaSilenceMs, createEnergyEndpointDetector, type EnergyEndpointEvent } from './energyEndpointDetector';

/** Feeds `level` every 50 ms from `fromMs` (inclusive) to `toMs` (exclusive) and returns the events. */
function feed(
  detector: ReturnType<typeof createEnergyEndpointDetector>,
  level: number,
  fromMs: number,
  toMs: number,
): Array<{ at: number; event: EnergyEndpointEvent }> {
  const events: Array<{ at: number; event: EnergyEndpointEvent }> = [];
  for (let at = fromMs; at < toMs; at += 50) {
    const event = detector.observe(level, at);
    if (event) events.push({ at, event });
  }
  return events;
}

describe('createEnergyEndpointDetector', () => {
  it('reports speech start, then end of speech after the configured silence', () => {
    const detector = createEnergyEndpointDetector({ silenceMs: 800 });
    expect(feed(detector, 0.003, 0, 1_000)).toEqual([]);
    expect(feed(detector, 0.08, 1_000, 2_500)).toEqual([{ at: 1_150, event: 'speech_start' }]);
    // Last voice sample at 2450: the turn ends 800 ms later, not before.
    const silence = feed(detector, 0.003, 2_500, 4_000);
    expect(silence).toEqual([{ at: 3_250, event: 'end_of_speech' }]);
  });

  it('keeps waiting while speech resumes before the silence delay', () => {
    const detector = createEnergyEndpointDetector({ silenceMs: 800 });
    feed(detector, 0.08, 0, 1_000);
    expect(feed(detector, 0.003, 1_000, 1_600)).toEqual([]);
    expect(feed(detector, 0.08, 1_600, 2_000)).toEqual([]);
    expect(feed(detector, 0.003, 2_000, 3_000)).toEqual([{ at: 2_750, event: 'end_of_speech' }]);
    // One utterance per detector.
    expect(feed(detector, 0.08, 3_000, 4_000)).toEqual([]);
  });

  it('ignores clicks shorter than the speech minimum and still catches the next utterance', () => {
    const detector = createEnergyEndpointDetector({ silenceMs: 400, startHoldMs: 100, minSpeechMs: 250 });
    expect(feed(detector, 0.1, 0, 150)).toEqual([{ at: 100, event: 'speech_start' }]);
    expect(feed(detector, 0.002, 150, 1_000)).toEqual([]);
    expect(detector.isSpeaking()).toBe(false);
    expect(feed(detector, 0.1, 1_000, 1_600).map((e) => e.event)).toEqual(['speech_start']);
    expect(feed(detector, 0.002, 1_600, 2_200).map((e) => e.event)).toEqual(['end_of_speech']);
  });

  it('adapts the threshold to a noisy room so steady noise is not speech', () => {
    const detector = createEnergyEndpointDetector({ silenceMs: 800 });
    // Steady fan noise at 0.01 raises the floor; it never counts as speech.
    expect(feed(detector, 0.01, 0, 5_000)).toEqual([]);
    expect(detector.threshold()).toBeGreaterThan(0.02);
    expect(feed(detector, 0.1, 5_000, 5_500).map((e) => e.event)).toEqual(['speech_start']);
  });

  it('clamps the silence delay into its supported range', () => {
    expect(clampNovaSilenceMs(10)).toBe(200);
    expect(clampNovaSilenceMs(99_999)).toBe(5_000);
    expect(clampNovaSilenceMs('x')).toBe(800);
  });
});

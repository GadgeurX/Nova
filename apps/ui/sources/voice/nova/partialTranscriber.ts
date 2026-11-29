/**
 * Nova: live partial transcripts for recorder-based STT (Whisper over HTTP).
 *
 * Every `intervalMs` the audio captured so far is sent for transcription, so the composer can show
 * the text while the user is still speaking. At most one request is in flight: a tick that finds a
 * request still running is skipped. A response is applied only if it is newer than the last applied
 * one and the transcriber has not been stopped, so a slow partial never overwrites the final text.
 */
export type PartialTranscriberDeps<TSnapshot> = Readonly<{
  intervalMs: number;
  /** The audio captured so far, or null when there is nothing new worth sending. */
  takeSnapshot: () => TSnapshot | null;
  transcribe: (snapshot: TSnapshot) => Promise<string | null>;
  onPartial: (text: string) => void;
  setInterval?: (fn: () => void, ms: number) => unknown;
  clearInterval?: (handle: unknown) => void;
}>;

export type PartialTranscriber = Readonly<{
  start: () => void;
  stop: () => void;
  /** Runs one tick now (used by the interval and by tests). */
  tick: () => Promise<void>;
  isInFlight: () => boolean;
}>;

export function createPartialTranscriber<TSnapshot>(deps: PartialTranscriberDeps<TSnapshot>): PartialTranscriber {
  const setTimer = deps.setInterval ?? ((fn: () => void, ms: number) => setInterval(fn, ms));
  const clearTimer = deps.clearInterval ?? ((handle: unknown) => clearInterval(handle as ReturnType<typeof setInterval>));

  let timer: unknown = null;
  let stopped = false;
  let inFlight = false;
  let nextSeq = 0;
  let lastAppliedSeq = -1;
  let lastText = '';

  const tick = async (): Promise<void> => {
    if (stopped || inFlight) return;
    const snapshot = deps.takeSnapshot();
    if (snapshot === null) return;
    const seq = nextSeq++;
    inFlight = true;
    try {
      const text = (await deps.transcribe(snapshot))?.trim() ?? '';
      if (stopped || seq <= lastAppliedSeq || !text) return;
      lastAppliedSeq = seq;
      if (text === lastText) return;
      lastText = text;
      deps.onPartial(text);
    } catch {
      // A failed partial is not a turn failure: the final transcription reports real errors.
    } finally {
      inFlight = false;
    }
  };

  return {
    start: () => {
      if (timer !== null || stopped) return;
      timer = setTimer(() => {
        void tick();
      }, Math.max(250, deps.intervalMs));
    },
    stop: () => {
      stopped = true;
      if (timer !== null) clearTimer(timer);
      timer = null;
    },
    tick,
    isInFlight: () => inFlight,
  };
}

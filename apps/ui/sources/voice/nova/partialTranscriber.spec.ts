import { describe, expect, it } from 'vitest';

import { createPartialTranscriber } from './partialTranscriber';

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

describe('createPartialTranscriber', () => {
  it('keeps one request in flight and skips ticks meanwhile', async () => {
    const pending: Array<ReturnType<typeof deferred<string | null>>> = [];
    const partials: string[] = [];
    let snapshots = 0;
    const transcriber = createPartialTranscriber<number>({
      intervalMs: 1_200,
      takeSnapshot: () => ++snapshots,
      transcribe: () => {
        const next = deferred<string | null>();
        pending.push(next);
        return next.promise;
      },
      onPartial: (text) => partials.push(text),
    });

    const first = transcriber.tick();
    await transcriber.tick();
    expect(pending).toHaveLength(1);
    expect(snapshots).toBe(1);

    pending[0]!.resolve('bonjour');
    await first;
    expect(partials).toEqual(['bonjour']);

    const second = transcriber.tick();
    pending[1]!.resolve('bonjour Nova');
    await second;
    expect(partials).toEqual(['bonjour', 'bonjour Nova']);
  });

  it('drops a partial that answers after stop, so it never overwrites the final text', async () => {
    const pending = deferred<string | null>();
    const partials: string[] = [];
    const transcriber = createPartialTranscriber<number>({
      intervalMs: 1_200,
      takeSnapshot: () => 1,
      transcribe: () => pending.promise,
      onPartial: (text) => partials.push(text),
    });
    const tick = transcriber.tick();
    transcriber.stop();
    pending.resolve('texte périmé');
    await tick;
    expect(partials).toEqual([]);
  });

  it('does not send when there is no new audio and survives a failed request', async () => {
    const partials: string[] = [];
    let calls = 0;
    let snapshot: number | null = null;
    const transcriber = createPartialTranscriber<number>({
      intervalMs: 1_200,
      takeSnapshot: () => snapshot,
      transcribe: async () => {
        calls += 1;
        if (calls === 1) throw new Error('stt_timeout');
        return 'ça marche';
      },
      onPartial: (text) => partials.push(text),
    });
    await transcriber.tick();
    expect(calls).toBe(0);
    snapshot = 1;
    await transcriber.tick();
    await transcriber.tick();
    expect(calls).toBe(2);
    expect(partials).toEqual(['ça marche']);
  });

  it('runs on its interval until stopped', () => {
    const timers: Array<{ fn: () => void; ms: number; cleared: boolean }> = [];
    const transcriber = createPartialTranscriber<number>({
      intervalMs: 1_200,
      takeSnapshot: () => null,
      transcribe: async () => null,
      onPartial: () => {},
      setInterval: (fn, ms) => {
        const timer = { fn, ms, cleared: false };
        timers.push(timer);
        return timer;
      },
      clearInterval: (handle) => {
        (handle as { cleared: boolean }).cleared = true;
      },
    });
    transcriber.start();
    transcriber.start();
    expect(timers).toHaveLength(1);
    expect(timers[0]!.ms).toBe(1_200);
    transcriber.stop();
    expect(timers[0]!.cleared).toBe(true);
  });
});

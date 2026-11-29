import { Platform } from 'react-native';

import { getOrCreateWebAudioContext } from '@/voice/output/webAudioContext';

/**
 * Nova: microphone capture on web (browser and the Tauri desktop WKWebView).
 *
 * One getUserMedia stream feeds a MediaRecorder (optional: the recorded audio, readable as a growing
 * snapshot for live partial transcripts) and an AnalyserNode sampled every `levelIntervalMs` for the
 * energy endpoint detector. Sampling stops with the capture.
 */
export type NovaMicCapture = Readonly<{
  mimeType: string;
  /** All audio recorded so far, or null when nothing new was recorded since the last snapshot. */
  snapshot: () => Blob | null;
  /** Stops recording and the microphone; resolves with the whole recording (null without recorder). */
  stop: () => Promise<Blob | null>;
  /** Releases the microphone and drops the recording. */
  cancel: () => void;
}>;

const RECORDER_MIME_TYPES = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];

export function isNovaWebMicCaptureSupported(): boolean {
  if (Platform.OS !== 'web') return false;
  const nav = (globalThis as { navigator?: Navigator }).navigator;
  return typeof nav?.mediaDevices?.getUserMedia === 'function'
    && typeof (globalThis as { MediaRecorder?: unknown }).MediaRecorder === 'function';
}

function pickRecorderMimeType(): string {
  const Recorder = (globalThis as { MediaRecorder?: typeof MediaRecorder }).MediaRecorder;
  for (const type of RECORDER_MIME_TYPES) {
    try {
      if (Recorder?.isTypeSupported?.(type)) return type;
    } catch {
      // try the next one
    }
  }
  return '';
}

function readRms(analyser: AnalyserNode, buffer: Float32Array<ArrayBuffer>): number {
  analyser.getFloatTimeDomainData(buffer);
  let sum = 0;
  for (let i = 0; i < buffer.length; i += 1) {
    const sample = buffer[i] ?? 0;
    sum += sample * sample;
  }
  return Math.sqrt(sum / buffer.length);
}

export async function startNovaWebMicCapture(opts: Readonly<{
  record: boolean;
  onLevel?: (level: number, nowMs: number) => void;
  levelIntervalMs?: number;
  timesliceMs?: number;
}>): Promise<NovaMicCapture> {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
  });

  let released = false;
  let levelTimer: ReturnType<typeof setInterval> | null = null;
  let sourceNode: MediaStreamAudioSourceNode | null = null;

  const releaseMic = () => {
    if (released) return;
    released = true;
    if (levelTimer) clearInterval(levelTimer);
    levelTimer = null;
    try {
      sourceNode?.disconnect();
    } catch {
      // ignore
    }
    stream.getTracks().forEach((track) => {
      try {
        track.stop();
      } catch {
        // ignore
      }
    });
  };

  if (opts.onLevel) {
    const ctx = getOrCreateWebAudioContext() as AudioContext | null;
    if (ctx) {
      if (ctx.state !== 'running') void ctx.resume?.().catch(() => {});
      sourceNode = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 1024;
      sourceNode.connect(analyser);
      const buffer = new Float32Array(new ArrayBuffer(analyser.fftSize * 4));
      const onLevel = opts.onLevel;
      levelTimer = setInterval(() => {
        if (released) return;
        onLevel(readRms(analyser, buffer), Date.now());
      }, Math.max(20, opts.levelIntervalMs ?? 50));
    }
  }

  let recorder: MediaRecorder | null = null;
  const chunks: Blob[] = [];
  let snapshotChunkCount = 0;
  const mimeType = opts.record ? pickRecorderMimeType() : '';
  if (opts.record) {
    try {
      recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) chunks.push(event.data);
      };
      recorder.start(Math.max(100, opts.timesliceMs ?? 300));
    } catch (error) {
      releaseMic();
      throw error;
    }
  }

  const effectiveMime = recorder?.mimeType || mimeType || 'audio/webm';
  const wholeRecording = () => (chunks.length > 0 ? new Blob(chunks, { type: effectiveMime }) : null);

  return {
    mimeType: effectiveMime,
    snapshot: () => {
      if (chunks.length === snapshotChunkCount) return null;
      snapshotChunkCount = chunks.length;
      return wholeRecording();
    },
    stop: async () => {
      const active = recorder;
      recorder = null;
      if (active && active.state !== 'inactive') {
        await new Promise<void>((resolve) => {
          active.onstop = () => resolve();
          try {
            active.stop();
          } catch {
            resolve();
          }
          setTimeout(resolve, 2_000);
        });
      }
      releaseMic();
      return wholeRecording();
    },
    cancel: () => {
      const active = recorder;
      recorder = null;
      try {
        if (active && active.state !== 'inactive') active.stop();
      } catch {
        // ignore
      }
      chunks.length = 0;
      releaseMic();
    },
  };
}

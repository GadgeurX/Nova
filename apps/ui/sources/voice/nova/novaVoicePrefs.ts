import { MMKV } from 'react-native-mmkv';
import { Platform } from 'react-native';
import { create } from 'zustand';

import { clampNovaSilenceMs, NOVA_DEFAULT_SILENCE_MS } from './energyEndpointDetector';

/**
 * Nova voice preferences. They are per device (not account-synced): the Mac runs hands-free with
 * Whisper while the iPhone stays push-to-talk. Every Nova behavior can be turned off here, which
 * restores the original Happier behavior for that feature.
 */
export type NovaVoicePrefs = Readonly<{
  /** Live dictation text in the composer (device STT interim results, Whisper partials). */
  liveText: boolean;
  /** Hands-free turns with the Whisper (openai_compat) STT: end-of-speech detection and auto re-listen. */
  whisperHandsFree: boolean;
  /** Silence that ends a hands-free Whisper turn, in ms. */
  silenceMs: number;
  /** Speaking over a voice reply stops it and listens (no echo cancellation yet: off by default). */
  voiceInterrupt: boolean;
  /**
   * How voice replies are spoken. `summary`: only a short spoken line (written by the agent, or the
   * first useful sentence). `full`: the whole reply, sentence by sentence, without code or tables.
   * `off`: nothing is spoken. `original`: Happier's own behavior, untouched.
   */
  speechMode: NovaSpeechMode;
  /**
   * Speech to text. `apple`: Apple's on-device recognition copied from Fred (live text, Apple's
   * microphone filtering, automatic end of sentence on Mac). `settings`: the provider chosen in the
   * voice settings (Whisper, device dictation, as in Happier).
   */
  sttEngine: NovaSttEngine;
  /** Apple's microphone voice processing (echo cancellation, noise reduction) for Fred's dictation. */
  speechVoiceProcessing: boolean;
  /** Dictation vocabulary (one term per line), favored by Apple's recognizer. */
  speechTerms: string;
  /** Dictation corrections, one per line: "heard → meant". Kept on this device only. */
  speechCorrections: string;
  /**
   * Voice agent (Assistant vocal, Mac): wait for the wake word « Nova » before a turn is sent, as
   * in Fred. Off: every sentence heard is sent (continuous conversation).
   */
  agentWakeWord: boolean;
  /** Silence (ms) after the last words before a dictation is sent (Fred's dictation, Mac). */
  speechPauseMs: number;
  /**
   * Voice of Nova's spoken replies (voix/novaVoixNova.ts): `auto` (an installed Premium system
   * voice, else Kokoro), `kokoro` (the TTS of the voice settings) or a system voice identifier.
   */
  voixNova: string;
}>;

export const NOVA_SPEECH_PAUSE_MIN_MS = 1000;
export const NOVA_SPEECH_PAUSE_MAX_MS = 4000;
export const NOVA_SPEECH_PAUSE_DEFAULT_MS = 3000;
export function clampNovaSpeechPauseMs(value: number): number {
  if (!Number.isFinite(value)) return NOVA_SPEECH_PAUSE_DEFAULT_MS;
  return Math.min(NOVA_SPEECH_PAUSE_MAX_MS, Math.max(NOVA_SPEECH_PAUSE_MIN_MS, Math.round(value)));
}

export const NOVA_STT_ENGINES = ['apple', 'settings'] as const;
export type NovaSttEngine = (typeof NOVA_STT_ENGINES)[number];

export const NOVA_SPEECH_MODES = ['summary', 'full', 'off', 'original'] as const;
export type NovaSpeechMode = (typeof NOVA_SPEECH_MODES)[number];

/** True when Nova's speech pipeline (sentence requests, protections) replaces Happier's. */
export function isNovaSpeechPipelineEnabled(prefs: NovaVoicePrefs = getNovaVoicePrefs()): boolean {
  return prefs.speechMode !== 'original';
}

const STORAGE_KEY = 'nova-voice-prefs-v1';

/**
 * Nova builds set `EXPO_PUBLIC_NOVA_VOICE_DEFAULTS=1` (apps/ui/nova/nova.env). Without it (the
 * official Happier build) every Nova behavior defaults to off, so Happier behaves as upstream.
 */
export function isNovaVoiceBuild(): boolean {
  return process.env.EXPO_PUBLIC_NOVA_VOICE_DEFAULTS === '1';
}

export function defaultNovaVoicePrefs(
  platformOs: string = Platform.OS,
  novaBuild: boolean = isNovaVoiceBuild(),
): NovaVoicePrefs {
  return {
    liveText: novaBuild,
    whisperHandsFree: novaBuild && platformOs === 'web',
    silenceMs: NOVA_DEFAULT_SILENCE_MS,
    voiceInterrupt: false,
    speechMode: novaBuild ? 'summary' : 'original',
    sttEngine: novaBuild ? 'apple' : 'settings',
    // Mac: plain microphone like Fred (Apple's voice processing gives a 7-channel input there and
    // cancels any sound the Mac plays itself). iPhone: echo cancellation and noise reduction.
    speechVoiceProcessing: platformOs !== 'web',
    speechTerms: '',
    speechCorrections: '',
    agentWakeWord: novaBuild,
    speechPauseMs: NOVA_SPEECH_PAUSE_DEFAULT_MS,
    voixNova: 'auto',
  };
}

export function parseNovaVoicePrefs(raw: unknown, defaults: NovaVoicePrefs = defaultNovaVoicePrefs()): NovaVoicePrefs {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const bool = (key: 'liveText' | 'whisperHandsFree' | 'voiceInterrupt' | 'agentWakeWord'): boolean =>
    typeof obj[key] === 'boolean' ? (obj[key] as boolean) : (defaults[key] as boolean);
  return {
    liveText: bool('liveText'),
    whisperHandsFree: bool('whisperHandsFree'),
    silenceMs: typeof obj.silenceMs === 'number' ? clampNovaSilenceMs(obj.silenceMs) : defaults.silenceMs,
    voiceInterrupt: bool('voiceInterrupt'),
    speechMode: (NOVA_SPEECH_MODES as readonly unknown[]).includes(obj.speechMode)
      ? (obj.speechMode as NovaSpeechMode)
      : defaults.speechMode,
    sttEngine: (NOVA_STT_ENGINES as readonly unknown[]).includes(obj.sttEngine)
      ? (obj.sttEngine as NovaSttEngine)
      : defaults.sttEngine,
    speechVoiceProcessing: typeof obj.speechVoiceProcessing === 'boolean' ? obj.speechVoiceProcessing : defaults.speechVoiceProcessing,
    speechTerms: typeof obj.speechTerms === 'string' ? obj.speechTerms : defaults.speechTerms,
    speechCorrections: typeof obj.speechCorrections === 'string' ? obj.speechCorrections : defaults.speechCorrections,
    agentWakeWord: bool('agentWakeWord'),
    speechPauseMs: typeof obj.speechPauseMs === 'number' ? clampNovaSpeechPauseMs(obj.speechPauseMs) : defaults.speechPauseMs,
    voixNova: typeof obj.voixNova === 'string' && obj.voixNova.trim() ? obj.voixNova.trim() : defaults.voixNova,
  };
}

let mmkv: MMKV | null = null;
function getMmkv(): MMKV | null {
  if (mmkv) return mmkv;
  try {
    mmkv = new MMKV();
  } catch {
    mmkv = null;
  }
  return mmkv;
}

function loadPrefs(): NovaVoicePrefs {
  try {
    const raw = getMmkv()?.getString(STORAGE_KEY);
    return parseNovaVoicePrefs(raw ? JSON.parse(raw) : null);
  } catch {
    return defaultNovaVoicePrefs();
  }
}

const useNovaVoicePrefsStore = create<NovaVoicePrefs>(() => loadPrefs());

export function getNovaVoicePrefs(): NovaVoicePrefs {
  return useNovaVoicePrefsStore.getState();
}

export function useNovaVoicePrefs(): NovaVoicePrefs {
  return useNovaVoicePrefsStore((state) => state);
}

export function setNovaVoicePrefs(patch: Partial<NovaVoicePrefs>): void {
  const next = parseNovaVoicePrefs({ ...getNovaVoicePrefs(), ...patch });
  const current = getNovaVoicePrefs();
  if ((Object.keys(next) as (keyof NovaVoicePrefs)[]).every((key) => next[key] === current[key])) return;
  useNovaVoicePrefsStore.setState(next, true);
  try {
    getMmkv()?.set(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // The preference still applies for this run.
  }
}

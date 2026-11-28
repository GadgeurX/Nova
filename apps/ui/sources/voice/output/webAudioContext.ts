import { Platform } from 'react-native';

let cachedWebAudioContext: any | null = null;

function getWebAudioContextCtor(): any | null {
  return (globalThis as any).AudioContext ?? (globalThis as any).webkitAudioContext ?? null;
}

export function getOrCreateWebAudioContext(): any | null {
  if (Platform.OS !== 'web') return null;
  const Ctor = getWebAudioContextCtor();
  if (typeof Ctor !== 'function') return null;
  if (cachedWebAudioContext) return cachedWebAudioContext;
  try {
    cachedWebAudioContext = new Ctor();
  } catch {
    cachedWebAudioContext = null;
  }
  if (cachedWebAudioContext) installWebAudioGestureUnlock();
  return cachedWebAudioContext;
}

// Nova: WKWebView (Tauri desktop on macOS, Safari) keeps an AudioContext suspended until a user
// gesture resumes it, and may suspend it again later (interruption, device change). Voice replies
// are spoken asynchronously, long after the gesture that started the conversation, so we resume
// the shared context on every user gesture while it is not running. Purely additive: browsers
// that already allow playback see a no-op.
let gestureUnlockInstalled = false;

export function installWebAudioGestureUnlock(): void {
  if (gestureUnlockInstalled) return;
  if (Platform.OS !== 'web') return;
  const target: any = (globalThis as any).document ?? (globalThis as any).window ?? null;
  if (!target || typeof target.addEventListener !== 'function') return;
  gestureUnlockInstalled = true;

  const onGesture = () => {
    // Create the shared context inside the gesture so it starts unlocked.
    const ctx = getOrCreateWebAudioContext();
    if (!ctx || ctx.state === 'running' || ctx.state === 'closed') return;
    try {
      void ctx.resume?.();
    } catch {
      // ignore
    }
  };

  for (const type of ['pointerdown', 'keydown', 'touchend']) {
    try {
      target.addEventListener(type, onGesture, { capture: true, passive: true });
    } catch {
      // ignore
    }
  }
}

// Call this from a direct user gesture (e.g. button press) before doing async work.
// This is important because browsers may block audio output unless a user gesture
// has "unlocked" audio playback.
export function primeWebAudioPlayback(): void {
  if (Platform.OS !== 'web') return;
  const ctx = getOrCreateWebAudioContext();
  if (!ctx) return;

  try {
    void ctx.resume?.();
  } catch {
    // ignore
  }

  // Best-effort: play a tiny silent buffer to prime the audio graph.
  try {
    const buffer = ctx.createBuffer?.(1, 1, 22050);
    const source = ctx.createBufferSource?.();
    if (!buffer || !source) return;
    source.buffer = buffer;
    source.connect?.(ctx.destination);
    source.start?.(0);
    source.disconnect?.();
  } catch {
    // ignore
  }
}


installWebAudioGestureUnlock();

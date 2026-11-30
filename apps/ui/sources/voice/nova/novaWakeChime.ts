import { Platform } from 'react-native';

/** Nova: a short, quiet two-note chime when the wake word is heard (Mac / web only). */
export function playNovaWakeChime(): void {
  if (Platform.OS !== 'web') return;
  try {
    const Ctx = (globalThis as any).AudioContext ?? (globalThis as any).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    const notes = [880, 1320];
    notes.forEach((frequency, index) => {
      const start = ctx.currentTime + index * 0.09;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = frequency;
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.08, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.12);
      osc.connect(gain).connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.14);
    });
    setTimeout(() => { void ctx.close?.(); }, 600);
  } catch {
    // A missing chime never blocks the turn.
  }
}

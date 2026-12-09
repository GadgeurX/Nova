import { beforeEach, describe, expect, it, vi } from 'vitest';

// System boundary: the Tauri bridge to the native app (the token comes from the Keychain through it).
const tauri = vi.hoisted(() => ({
  jeton: null as string | null,
  ecouteur: null as (() => void) | null,
}));
vi.mock('@/utils/platform/tauri', () => ({
  isTauriDesktop: () => true,
  invokeTauri: async (commande: string) => (commande === 'nova_cerveau_jeton' ? tauri.jeton : null),
  listenTauriEvent: async (_evenement: string, rappel: () => void) => {
    tauri.ecouteur = rappel;
    return () => undefined;
  },
}));
vi.mock('react-native', () => ({ Platform: { OS: 'web' } }));

async function attendre(condition: () => boolean): Promise<void> {
  for (let i = 0; i < 50 && !condition(); i += 1) await new Promise((r) => setTimeout(r, 1));
}

describe('novaCerveauJeton on the Mac', () => {
  beforeEach(() => {
    vi.resetModules();
    tauri.jeton = null;
    tauri.ecouteur = null;
    globalThis.localStorage?.clear();
  });

  it('uses the Keychain token read by the listening, without typing it', async () => {
    tauri.jeton = 'jeton-du-trousseau';
    const { chargerNovaCerveauJeton, lireNovaCerveauJeton } = await import('./novaCerveauJeton');
    chargerNovaCerveauJeton();
    await attendre(() => lireNovaCerveauJeton() !== null);
    expect(lireNovaCerveauJeton()).toBe('jeton-du-trousseau');
  });

  it('picks the token up when the listening reads it after the screen opened', async () => {
    const { chargerNovaCerveauJeton, lireNovaCerveauJeton } = await import('./novaCerveauJeton');
    chargerNovaCerveauJeton();
    await attendre(() => tauri.ecouteur !== null);
    expect(lireNovaCerveauJeton()).toBeNull();
    tauri.jeton = 'lu-plus-tard';
    tauri.ecouteur?.();
    await attendre(() => lireNovaCerveauJeton() !== null);
    expect(lireNovaCerveauJeton()).toBe('lu-plus-tard');
  });
});

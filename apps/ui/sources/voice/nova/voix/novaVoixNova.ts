/**
 * Nova: which voice speaks Nova's replies on this device. The preference (`voixNova` in
 * novaVoicePrefs) is `auto` (an installed Premium system voice, else Kokoro), `kokoro` (the TTS
 * configured in the voice settings, Kokoro on the PC) or the identifier of one system voice.
 * A chosen voice that is no longer installed falls back to Kokoro.
 */
export type NovaQualiteVoix = 'premium' | 'enhanced' | 'default';

export type NovaVoixSysteme = Readonly<{ id: string; nom: string; qualite: NovaQualiteVoix }>;

export const NOVA_VOIX_AUTO = 'auto';
export const NOVA_VOIX_KOKORO = 'kokoro';

const RANG: Record<NovaQualiteVoix, number> = { premium: 0, enhanced: 1, default: 2 };

/** Premium voices first, then enhanced, then the others; by name within each. */
export function trierVoix(voix: ReadonlyArray<NovaVoixSysteme>): NovaVoixSysteme[] {
  return [...voix].sort((a, b) => RANG[a.qualite] - RANG[b.qualite] || a.nom.localeCompare(b.nom, 'fr'));
}

/** The system voice to speak with, or null for Kokoro. */
export function choisirVoixNova(preference: string, voix: ReadonlyArray<NovaVoixSysteme>): string | null {
  if (preference === NOVA_VOIX_KOKORO) return null;
  if (preference === NOVA_VOIX_AUTO) return trierVoix(voix).find((v) => v.qualite === 'premium')?.id ?? null;
  return voix.some((v) => v.id === preference) ? preference : null;
}

/**
 * A downloaded Premium voice can be declared `enhanced` (Daniel Premium on macOS:
 * `com.apple.ttsbundle.siri_Daniel_fr-FR_premium`, named « Daniel (Enhanced) »); its identifier
 * always says premium, so it decides.
 */
function qualite(id: string, declaree: unknown): NovaQualiteVoix {
  if (/premium/iu.test(id) || declaree === 'premium') return 'premium';
  return declaree === 'enhanced' ? 'enhanced' : 'default';
}

/** « Daniel (Enhanced) » reads « Daniel »: the quality is shown on its own. */
function nomSansQualite(nom: string): string {
  return nom.replace(/\s*\((?:enhanced|premium|améliorée)\)\s*$/iu, '').trim() || nom;
}

/** The Mac's list (`nova_voix_liste`: `[{id, nom, langue, qualite}]`). */
export function lireVoixMac(brut: unknown): NovaVoixSysteme[] {
  if (!Array.isArray(brut)) return [];
  return brut.flatMap((v) => {
    if (!v || typeof v !== 'object') return [];
    const { id, nom } = v as Record<string, unknown>;
    if (typeof id !== 'string' || !id || typeof nom !== 'string') return [];
    return [{ id, nom: nomSansQualite(nom), qualite: qualite(id, (v as Record<string, unknown>).qualite) }];
  });
}

type VoixExpo = Readonly<{ identifier: string; name: string; quality: string; language: string }>;

/**
 * The iPhone's French voices from expo-speech, which reports Premium voices as `Default`: their
 * identifier (`com.apple.voice.premium.…`) tells them apart.
 */
export function lireVoixExpo(voix: ReadonlyArray<VoixExpo>): NovaVoixSysteme[] {
  return voix
    .filter((v) => v.language.toLowerCase().startsWith('fr'))
    .map((v) => ({
      id: v.identifier,
      nom: nomSansQualite(v.name),
      qualite: qualite(v.identifier, v.quality === 'Enhanced' ? 'enhanced' : 'default'),
    }));
}

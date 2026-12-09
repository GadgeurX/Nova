import { invokeTauri, isTauriDesktop } from '@/utils/platform/tauri';
import { novaSpeechDiag } from '@/voice/nova/fred/novaAppleSpeech';
import { isNovaVoiceBuild } from '@/voice/nova/novaVoicePrefs';

/**
 * Nova (Mac): is Romain in a meeting now? A meeting of the calendar under way, or a call app whose
 * other side the ambient listening captures (`nova_en_reunion`). Read once when it matters, never
 * followed. Elsewhere, and when the app cannot tell, false.
 */
export async function novaEnReunion(): Promise<boolean> {
  if (!isNovaVoiceBuild() || !isTauriDesktop()) return false;
  try {
    return (await invokeTauri<boolean>('nova_en_reunion')) === true;
  } catch (error) {
    novaSpeechDiag(`meeting check failed: ${error instanceof Error ? error.message : String(error)}`);
    return false;
  }
}

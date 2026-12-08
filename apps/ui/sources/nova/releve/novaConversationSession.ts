import { normalizeNonEmptyString } from '@/voice/shared/normalizeNonEmptyString';
import { isNovaVoiceBuild } from '@/voice/nova/novaVoicePrefs';
import { readPinnedVoiceHome } from '@/voice/sessionBinding/pinnedVoiceHome';
import { isNovaCoordinatorSessionMetadata } from '@happier-dev/protocol';
import { isSameVoiceHomeDirectory } from '@/voice/sessionBinding/voiceConversationSession';

/** The Nova coordinator conversation of the account (account setting), when there is one. */
export function readNovaConversationSessionId(voice: unknown): string | null {
  return normalizeNonEmptyString((voice as any)?.adapters?.local_conversation?.agent?.voiceHomeConversationSessionId);
}

/**
 * Whether a session is the Nova conversation, the only place "Résumer et repartir" appears: the
 * shared voice-home conversation, or a coordinator Nova tagged in the voice-home folder. Never a project session.
 */
export function isNovaConversationSession(params: Readonly<{ voice: unknown; sessionId: string; metadata: unknown }>): boolean {
  if (!isNovaVoiceBuild()) return false;
  const sessionId = normalizeNonEmptyString(params.sessionId);
  if (!sessionId) return false;
  if (readNovaConversationSessionId(params.voice) === sessionId) return true;
  const pinned = readPinnedVoiceHome({ voice: params.voice });
  return Boolean(pinned)
    && isNovaCoordinatorSessionMetadata(params.metadata)
    && isSameVoiceHomeDirectory((params.metadata as any)?.path, pinned?.directory);
}

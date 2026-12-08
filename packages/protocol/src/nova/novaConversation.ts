import { readSystemSessionMetadataFromMetadata } from '../sessionControl/contract.js';

/** Nova (the PC) tags the coordinator sessions it creates on a relève. */
export const NOVA_COORDINATOR_SESSION_TAG = 'nova-coordinateur';

/** The system session the app's voice home creates for the voice conversation. */
const VOICE_CONVERSATION_SYSTEM_SESSION_KEY = 'voice_conversation';

export function isNovaCoordinatorSessionMetadata(metadata: unknown): boolean {
  const tag = (metadata as { tag?: unknown } | null)?.tag;
  return typeof tag === 'string' && tag.trim() === NOVA_COORDINATOR_SESSION_TAG;
}

/** Notifications of the Nova conversation say who speaks, not the session's dated title. */
export const NOVA_CONVERSATION_NOTIFICATION_TITLE = 'Nova';

/** "Nova" for the Nova conversation, null for any other session (it keeps its own title). */
export function resolveNovaConversationNotificationTitle(metadata: unknown): string | null {
  return isNovaConversationSessionMetadata(metadata) ? NOVA_CONVERSATION_NOTIFICATION_TITLE : null;
}

/** Whether a session is the Nova conversation, from its own metadata: a coordinator, or the voice conversation. */
export function isNovaConversationSessionMetadata(metadata: unknown): boolean {
  if (isNovaCoordinatorSessionMetadata(metadata)) return true;
  return readSystemSessionMetadataFromMetadata({ metadata })?.key === VOICE_CONVERSATION_SYSTEM_SESSION_KEY;
}

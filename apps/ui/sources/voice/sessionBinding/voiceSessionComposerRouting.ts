import { resolveVoiceSessionBindingByConversationSessionId } from './resolveVoiceSessionBinding';
import { voiceSessionBindingStore } from './voiceSessionBindingStore';
import type { VoiceSessionBinding } from './voiceSessionBindingTypes';
import { isNovaVoiceBuild } from '@/voice/nova/novaVoicePrefs';

export function resolveVoiceSessionComposerRouting(params: Readonly<{
  conversationSessionId: string;
  store?: typeof voiceSessionBindingStore;
  sessionMetadata?: unknown;
}>): { kind: 'adapter_text'; binding: VoiceSessionBinding } | null {
  const binding = resolveVoiceSessionBindingByConversationSessionId({
    conversationSessionId: params.conversationSessionId,
    sessionMetadata: params.sessionMetadata,
    store: params.store ?? voiceSessionBindingStore,
  });
  if (!binding) return null;
  // Nova: the local conversation is the one Nova session, with its own Claude and no voice agent.
  // Text typed there is an ordinary message to that session (sent and cleared like any other).
  if (isNovaVoiceBuild() && binding.adapterId === 'local_conversation') return null;
  return { kind: 'adapter_text', binding };
}

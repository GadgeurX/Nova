import { isNovaVoiceBuild } from '@/voice/nova/novaVoicePrefs';

/**
 * Nova: voice started from a session's own composer stays in that session (local dictation sent as
 * the session's message, its reply read aloud), even when the account voice mode is the agent.
 * The global "Assistant vocal" entry goes to the shared Nova session (see setNovaPillSession).
 */
let directSessionId: string | null = null;

export function markNovaSessionVoiceStart(sessionId: string): void {
  if (!isNovaVoiceBuild()) return;
  const id = String(sessionId ?? '').trim();
  directSessionId = id || null;
}

export function clearNovaSessionVoiceStart(): void {
  directSessionId = null;
}

export function isNovaDirectSessionVoice(sessionId: string | null | undefined): boolean {
  const id = String(sessionId ?? '').trim();
  return Boolean(id) && directSessionId === id;
}

/**
 * Nova: the Assistant vocal pill speaks to ONE Claude session, Nova (shared by every device), by
 * dictating straight into it. No voice agent run: Nova's own session has all its tools, its history,
 * and the child sessions it starts report back to it.
 */
let pillSessionId: string | null = null;

export function setNovaPillSession(sessionId: string | null): void {
  const id = String(sessionId ?? '').trim();
  pillSessionId = id || null;
}

export function getNovaPillSession(): string | null {
  return pillSessionId;
}

export function isNovaPillSession(sessionId: string | null | undefined): boolean {
  const id = String(sessionId ?? '').trim();
  return Boolean(id) && pillSessionId === id;
}

/** The local conversation mode for this control session: the account mode, unless Nova routes it to the session. */
export function resolveLocalConversationModeForSession(
  config: { conversationMode?: string } | null | undefined,
  sessionId: string | null | undefined,
): 'direct_session' | 'agent' {
  if (isNovaDirectSessionVoice(sessionId) || isNovaPillSession(sessionId)) return 'direct_session';
  return config?.conversationMode === 'agent' ? 'agent' : 'direct_session';
}

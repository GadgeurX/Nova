import type { Message } from '@/sync/domains/messages/messageTypes';

/** The last assistant text of a session (thinking and peer messages excluded), or null. */
export function lastNovaReplyText(messages: readonly Message[]): string | null {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index];
    if (message?.kind === 'user-text') return null;
    if (message?.kind !== 'agent-text' || message.isThinking === true || message.peer) continue;
    const text = typeof message.text === 'string' ? message.text.trim() : '';
    if (text) return text;
  }
  return null;
}

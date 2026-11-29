import type { Message } from '@/sync/domains/messages/messageTypes';
import { NOVA_SPOKEN_MARKER } from '@/voice/nova/novaSpokenSummary';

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

/**
 * The reply as written on screen: the spoken line (starting with the speaker marker) is for the
 * voice only. A reply made only of that line is shown without the marker.
 */
export function novaReplyDisplayText(text: string): string {
  const lines = text.split('\n');
  const spoken = (line: string) => line.trimStart().startsWith(NOVA_SPOKEN_MARKER);
  const written = lines.filter((line) => !spoken(line)).join('\n').trim();
  if (written) return written;
  return lines
    .map((line) => (spoken(line) ? line.trimStart().slice(NOVA_SPOKEN_MARKER.length) : line))
    .join('\n')
    .trim();
}

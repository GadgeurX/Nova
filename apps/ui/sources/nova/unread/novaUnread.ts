import { messageAttentionImpact } from '@/sync/domains/messages/messageUserAttention';
import type { Message } from '@/sync/domains/messages/messageTypes';
import { isNovaSurveillantMessage } from '@/voice/nova/novaSurveillantMessage';

export type NovaUnreadSummary = Readonly<{
  /** Nova replies after the read cursor: one per reply, however many text blocks it has. */
  count: number;
  /** Where "Nouveaux messages" goes: the first new surveillant message or Nova reply. */
  firstUnreadMessageId: string | null;
  /** Its sequence: the conversation opens there (`jumpSeq`). */
  firstUnreadSeq: number | null;
}>;

/**
 * What is new in the Nova conversation for Romain, from the session's synced read cursor
 * (`lastViewedSessionSeq`: what was shown on screen, or read aloud, on any device).
 */
export function summarizeNovaUnread(messages: ReadonlyArray<Message>, lastViewedSeq: number | undefined): NovaUnreadSummary {
  const cursor = lastViewedSeq ?? 0;
  const fresh = messages
    .filter((message) => typeof message.seq === 'number' && message.seq > cursor && messageAttentionImpact(message).affectsUnread)
    .sort((left, right) => (left.seq as number) - (right.seq as number));

  let count = 0;
  let first: Message | null = null;
  let inReply = false;
  for (const message of fresh) {
    if (message.kind === 'user-text') {
      inReply = false;
      if (isNovaSurveillantMessage(message)) first ??= message;
      continue;
    }
    if (message.kind !== 'agent-text' || message.isThinking) continue;
    first ??= message;
    if (!inReply) count += 1;
    inReply = true;
  }
  return { count, firstUnreadMessageId: first?.id ?? null, firstUnreadSeq: first?.seq ?? null };
}

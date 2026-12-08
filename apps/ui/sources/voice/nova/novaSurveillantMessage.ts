import type { Message } from '@/sync/domains/messages/messageTypes';

/**
 * Nova: messages written into the Nova session by the PC surveillant when a child session ends its
 * turn or waits for a permission. They are not Romain's words: Nova answers them on its own.
 */
export const NOVA_SURVEILLANT_PREFIX = '[Surveillant Nova]';

export function isNovaSurveillantText(text: unknown): boolean {
  return String(text ?? '').trimStart().startsWith(NOVA_SURVEILLANT_PREFIX);
}

export function isNovaSurveillantMessage(message: Message | undefined): boolean {
  return message?.kind === 'user-text' && isNovaSurveillantText(message.text);
}

import { storage } from '@/sync/domains/state/storage';
import { readStoredSessionMessages } from '@/sync/domains/messages/readStoredSessionMessages';
import type { Message } from '@/sync/domains/messages/messageTypes';
import {
  captureSessionTurnBaseline,
  waitForTurnFinalAssistantText,
} from '@/voice/runtime/waitForNextAssistantTextMessage';
import { novaSpeechDiag } from './fred/novaAppleSpeech';

/**
 * Nova: messages written into the Nova session by the PC surveillant when a child session ends its
 * turn or waits for a permission. Nova answers them on its own, with no voice turn from this device;
 * that answer is the result Monsieur is waiting for, so its spoken line is read too.
 */
export const NOVA_SURVEILLANT_PREFIX = '[Surveillant Nova]';

export function isNovaSurveillantMessage(message: Message | undefined): boolean {
  return message?.kind === 'user-text' && String(message.text ?? '').trimStart().startsWith(NOVA_SURVEILLANT_PREFIX);
}

type Speak = (sessionId: string, reply: string) => Promise<void>;

let active: { sessionId: string; stop: () => void } | null = null;

/**
 * Watches the Nova session while the Assistant vocal is on. Each surveillant message seen after the
 * start is followed to the end of the turn it opened, then the final reply goes to `speak`.
 * Starting again on the same session keeps the running watcher; another session replaces it.
 */
export function startNovaSessionAnnouncer(sessionId: string, speak: Speak): void {
  if (active?.sessionId === sessionId) return;
  stopNovaSessionAnnouncer();

  const abort = new AbortController();
  const seen = new Set(readStoredSessionMessages(storage.getState(), sessionId).map((message) => message.id));

  const check = () => {
    if (abort.signal.aborted) return;
    for (const message of readStoredSessionMessages(storage.getState(), sessionId)) {
      if (seen.has(message.id)) continue;
      seen.add(message.id);
      if (!isNovaSurveillantMessage(message)) continue;
      void follow(message);
    }
  };

  const follow = async (message: Message) => {
    // Messages at or before the surveillant's message are never the reply.
    const baseline = captureSessionTurnBaseline(sessionId);
    const localId = message.kind === 'user-text' ? message.localId ?? undefined : undefined;
    novaSpeechDiag(`session reply: surveillant message seen in ${sessionId}, waiting for Nova's answer`);
    const reply = await waitForTurnFinalAssistantText({ sessionId, baseline, signal: abort.signal, submittedUserLocalId: localId })
      .catch(() => null);
    if (abort.signal.aborted) return;
    if (!reply) {
      novaSpeechDiag('session reply: no answer to read');
      return;
    }
    novaSpeechDiag(`session reply: answer received (${reply.length} chars)`);
    await speak(sessionId, reply).catch((error) => {
      novaSpeechDiag(`session reply: not read: ${error instanceof Error ? error.message : String(error)}`);
    });
  };

  const unsubscribe = storage.subscribe(check);
  active = {
    sessionId,
    stop: () => {
      abort.abort();
      unsubscribe();
    },
  };
  novaSpeechDiag(`session reply: watching ${sessionId} for surveillant results`);
}

export function stopNovaSessionAnnouncer(): void {
  if (!active) return;
  const { sessionId, stop } = active;
  active = null;
  stop();
  novaSpeechDiag(`session reply: stopped watching ${sessionId}`);
}

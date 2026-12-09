import { storage } from '@/sync/domains/state/storage';
import { readStoredSessionMessages } from '@/sync/domains/messages/readStoredSessionMessages';
import { registerSessionRealtimeTranscriptConsumer } from '@/sync/runtime/sessionRealtimeTranscriptConsumers';
import type { Message } from '@/sync/domains/messages/messageTypes';
import {
  captureSessionTurnBaseline,
  waitForTurnFinalAssistantText,
} from '@/voice/runtime/waitForNextAssistantTextMessage';
import { novaEnReunion } from '@/nova/ecoute/novaReunion';
import { novaSpeechDiag } from './fred/novaAppleSpeech';
import { isNovaSurveillantMessage } from './novaSurveillantMessage';

/**
 * Nova: every reply in the Nova conversation is read aloud (its spoken line), whatever sent the
 * message: typed text, a surveillant result relayed by the PC, a message from another device. The
 * messages whose reply a voice turn reads itself (Assistant vocal, session dictation, ambient
 * listening) are marked by that turn and left to it. Silent during a meeting: the reply stays on
 * screen.
 */
type Speak = (sessionId: string, reply: string) => Promise<void>;
type AnnouncerOptions = Readonly<{ isInMeeting?: () => Promise<boolean> }>;

/** Older messages (history loaded later) are never read. */
const RECENT_MESSAGE_MS = 2 * 60_000;

let active: { sessionId: string; stop: () => void } | null = null;
const readByTurn = new Set<string>();

/** A voice turn reads the reply to its own message (by local id). */
export function markNovaReplyReadByTurn(localId: string | null | undefined): void {
  if (localId) readByTurn.add(localId);
}

/** The voice turn stopped waiting before the reply came: the conversation reads it. */
export function releaseNovaReplyReadByTurn(localId: string | null | undefined): void {
  if (localId) readByTurn.delete(localId);
}

/**
 * Watches the Nova session. Each user message seen after the start is followed to the end of the
 * turn it opened, then the final reply goes to `speak`. A newer message replaces the one being
 * followed, so a burst of messages is read once. Starting again on the same session keeps the
 * running watcher; another session replaces it.
 */
export function startNovaSessionAnnouncer(sessionId: string, speak: Speak, options: AnnouncerOptions = {}): void {
  if (active?.sessionId === sessionId) return;
  stopNovaSessionAnnouncer();

  const isInMeeting = options.isInMeeting ?? novaEnReunion;
  const abort = new AbortController();
  const startedAt = Date.now();
  const seen = new Set(readStoredSessionMessages(storage.getState(), sessionId).map((message) => message.id));
  let following: AbortController | null = null;

  const check = () => {
    if (abort.signal.aborted) return;
    for (const message of readStoredSessionMessages(storage.getState(), sessionId)) {
      if (seen.has(message.id)) continue;
      seen.add(message.id);
      if (message.kind !== 'user-text') continue;
      if (typeof message.createdAt === 'number' && message.createdAt < startedAt - RECENT_MESSAGE_MS) continue;
      following?.abort();
      following = new AbortController();
      void follow(message, following.signal);
    }
  };

  const follow = async (message: Message, signal: AbortSignal) => {
    // Messages at or before this one are never the reply.
    const baseline = captureSessionTurnBaseline(sessionId);
    const localId = message.kind === 'user-text' ? message.localId ?? undefined : undefined;
    const origin = isNovaSurveillantMessage(message) ? 'surveillant message' : 'message';
    novaSpeechDiag(`session reply: ${origin} seen in ${sessionId}, waiting for Nova's answer`);
    const reply = await waitForTurnFinalAssistantText({ sessionId, baseline, signal, submittedUserLocalId: localId })
      .catch(() => null);
    if (signal.aborted || abort.signal.aborted) return;
    if (localId && readByTurn.delete(localId)) return;
    if (!reply) {
      novaSpeechDiag('session reply: no answer to read');
      return;
    }
    if (await isInMeeting().catch(() => false)) {
      novaSpeechDiag('session reply: in a meeting, answer left on screen');
      return;
    }
    if (signal.aborted || abort.signal.aborted) return;
    novaSpeechDiag(`session reply: answer received (${reply.length} chars)`);
    await speak(sessionId, reply).catch((error) => {
      novaSpeechDiag(`session reply: not read: ${error instanceof Error ? error.message : String(error)}`);
    });
  };

  // The reader consumes the conversation's messages as they come, open on screen or not: without
  // this, sync delivers only a hidden session's bodyless facts and nothing new is ever seen.
  const releaseConsumer = registerSessionRealtimeTranscriptConsumer(sessionId);
  const unsubscribe = storage.subscribe(check);
  active = {
    sessionId,
    stop: () => {
      abort.abort();
      following?.abort();
      unsubscribe();
      releaseConsumer();
    },
  };
  novaSpeechDiag(`session reply: watching ${sessionId}`);
}

export function stopNovaSessionAnnouncer(): void {
  if (!active) return;
  const { sessionId, stop } = active;
  active = null;
  stop();
  novaSpeechDiag(`session reply: stopped watching ${sessionId}`);
}

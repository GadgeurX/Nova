import {
  appendLocalVoiceAgentContextUpdate,
  abortLocalVoiceTurn,
  getLocalVoiceState,
  subscribeLocalVoiceState,
  stopLocalVoiceSession,
  speakNovaSessionReply,
  toggleLocalVoiceTurn,
} from '@/voice/local/localVoiceEngine';
import { startNovaSessionAnnouncer, stopNovaSessionAnnouncer } from '@/voice/nova/novaSessionAnnouncer';
import { prepareVoiceTextTurn } from '@/voice/local/sendVoiceTextTurn';
import { storage } from '@/sync/domains/state/storage';
import { VOICE_AGENT_GLOBAL_SESSION_ID } from '@/voice/agent/voiceAgentGlobalSessionId';
import { voiceAgentSessions } from '@/voice/agent/voiceAgentSessions';
import type { VoiceAdapterController, VoiceSessionMode, VoiceSessionSnapshot, VoiceSessionStatus } from '@/voice/session/types';
import { voiceSessionBindingManager } from '@/voice/sessionBinding/voiceSessionBindingRuntime';
import { localVoicePlaybackController } from '@/voice/runtime/VoicePlaybackController';
import {
  clearNovaSessionVoiceStart,
  getNovaPillSession,
  isNovaDirectSessionVoice,
  resolveLocalConversationModeForSession,
  setNovaPillSession,
} from '@/voice/nova/novaSessionVoiceRoute';
import { ensureNovaVoiceSession } from '@/voice/nova/novaVoiceSession';
import { novaVoiceTransition } from '@/voice/nova/novaVoiceStateMachine';
import { isNovaVoiceBuild } from '@/voice/nova/novaVoicePrefs';
import { isNovaReleveRunning } from '@/nova/releve/novaReleveState';
import { getNovaSessionDictationState, stopNovaSessionDictation } from '@/voice/nova/novaSessionDictation';

function mapLocalStatus(status: any): { status: VoiceSessionStatus; mode: VoiceSessionMode } {
  switch (status) {
    case 'recording':
      return { status: 'connected', mode: 'listening' };
    case 'transcribing':
      return { status: 'connected', mode: 'transcribing' };
    case 'sending':
      return { status: 'connected', mode: 'thinking' };
    case 'speaking':
      return { status: 'connected', mode: 'speaking' };
    case 'error':
      return { status: 'error', mode: 'idle' };
    case 'idle':
    default:
      return { status: 'disconnected', mode: 'idle' };
  }
}

export function createLocalConversationVoiceAdapter(): VoiceAdapterController {
  const id = 'local_conversation';

  const resolveConversationSessionId = (sessionId: string): string => {
    const settings: any = storage.getState().settings;
    const mode = resolveLocalConversationModeForSession(settings?.voice?.adapters?.local_conversation, sessionId);
    return mode === 'agent' ? VOICE_AGENT_GLOBAL_SESSION_ID : sessionId;
  };

  const getSnapshot = (): VoiceSessionSnapshot => {
    const local = getLocalVoiceState();
    const mapped = (() => {
      // Local voice keeps the sessionId set while the "call" is active, even when idle.
      if (local.status === 'idle' && local.sessionId) {
        return { status: 'connected' as const, mode: 'idle' as const };
      }
      return mapLocalStatus(local.status);
    })();
    return {
      adapterId: id,
      sessionId: local.sessionId,
      status: mapped.status,
      mode: mapped.mode,
      canStop: mapped.status !== 'disconnected',
      ...(local.error ? { errorCode: local.error, errorMessage: local.errorMessage ?? local.error } : {}),
    };
  };

  const toggle = async (opts: Readonly<{ sessionId: string }>) => {
    // Nova: no voice turn while the conversation is handed over to a new session.
    if (isNovaVoiceBuild() && isNovaReleveRunning()) return;
    const settings: any = storage.getState().settings;
    const startSessionId = String(opts.sessionId ?? '').trim();

    // Nova: the Assistant vocal dictates straight into the one Nova session (no voice agent run).
    if (
      isNovaVoiceBuild()
      && (settings?.voice?.adapters?.local_conversation?.conversationMode ?? 'direct_session') === 'agent'
      && !isNovaDirectSessionVoice(startSessionId)
    ) {
      if (getNovaSessionDictationState().phase !== 'idle') stopNovaSessionDictation();
      const current = getSnapshot();
      const active = getNovaPillSession();
      if (active && current.sessionId === active && current.status !== 'disconnected') {
        await toggleLocalVoiceTurn(active);
        return;
      }
      const novaSessionId = await ensureNovaVoiceSession();
      setNovaPillSession(novaSessionId);
      novaVoiceTransition('start', novaSessionId);
      startNovaSessionAnnouncer(novaSessionId, speakNovaSessionReply);
      if (current.sessionId && current.sessionId !== novaSessionId && current.status !== 'disconnected') {
        await stopLocalVoiceSession();
      }
      await toggleLocalVoiceTurn(novaSessionId);
      return;
    }

    const mode = resolveLocalConversationModeForSession(settings?.voice?.adapters?.local_conversation, startSessionId);

    const resolvedSessionId = mode === 'agent' ? VOICE_AGENT_GLOBAL_SESSION_ID : opts.sessionId;
    // Nova: one recognition at a time. The voice assistant ends a session composer dictation first,
    // so one utterance never reaches both the agent and a session.
    if (getNovaSessionDictationState().phase !== 'idle') stopNovaSessionDictation();
    if (mode === 'agent') {
      await voiceSessionBindingManager.ensureBound({
        adapterId: id,
        controlSessionId: resolvedSessionId,
        requestedTargetSessionId: startSessionId || null,
      });
    }
    const snap = getSnapshot();
    if (snap.sessionId && snap.sessionId !== resolvedSessionId && snap.status !== 'disconnected') {
      await stopLocalVoiceSession();
    }
    await toggleLocalVoiceTurn(resolvedSessionId);
  };

  const start = async (opts: Readonly<{ sessionId: string; initialContext?: string }>) => {
    const snap = getSnapshot();
    if (snap.status !== 'disconnected') return;
    await toggle({ sessionId: opts.sessionId });
  };

  const stop = async (_opts: Readonly<{ sessionId: string }>) => {
    await stopLocalVoiceSession();
    clearNovaSessionVoiceStart();
    setNovaPillSession(null);
    stopNovaSessionAnnouncer();
  };

  const interrupt = async (opts: Readonly<{ sessionId: string }>) => {
    await abortLocalVoiceTurn(resolveConversationSessionId(opts.sessionId));
  };

  const sendContextUpdate = (opts: Readonly<{ sessionId: string; update: string }>) => {
    appendLocalVoiceAgentContextUpdate(resolveConversationSessionId(opts.sessionId), opts.update);
  };

  const prepareTextTurn: NonNullable<VoiceAdapterController['prepareTextTurn']> = (opts) => {
    const settings: any = storage.getState().settings;
    const config = settings?.voice?.adapters?.local_conversation ?? {};
    const dispatch = prepareVoiceTextTurn({
      sessionId: opts.controlSessionId,
      playbackController: localVoicePlaybackController,
      voiceAgentSessions,
    });
    return async (durableDispatch) => {
      if (resolveLocalConversationModeForSession(config, opts.controlSessionId) !== 'agent') {
        throw new Error('voice_session_native_send_only');
      }
      await dispatch({ settings, userText: opts.text, durableDispatch });
    };
  };

  return {
    id,
    start,
    stop,
    toggle,
    interrupt,
    sendContextUpdate,
    prepareTextTurn,
    getSnapshot,
    subscribe: (listener) => subscribeLocalVoiceState(listener),
  };
}

import { t } from '@/text';
import { getNovaAppPrefs } from '@/nova/novaAppPrefs';
import { speakNovaNotice } from '@/voice/local/localVoiceEngine';
import { getNovaPillSession, setNovaPillSession } from '@/voice/nova/novaSessionVoiceRoute';
import { useVoiceTargetStore } from '@/voice/runtime/voiceTargetStore';
import { voiceSessionManager } from '@/voice/session/voiceSession';
import { useVoiceSessionStore } from '@/voice/session/voiceSessionStore';
import { adoptNovaVoiceConversation } from '@/voice/sessionBinding/voiceConversationSession';

import {
  getNovaCoordinatriceState,
  postNovaReleve,
  type NovaReleveResult,
} from './novaReleveApi';

import { isNovaReleveRunning, useNovaReleveStore } from './novaReleveState';

export { isNovaReleveRunning, useNovaReleveStore } from './novaReleveState';

export type NovaReleveSource = 'text' | 'voice';

export type NovaReleveOutcome =
  | Readonly<{ kind: 'switched'; result: NovaReleveResult }>
  | Readonly<{ kind: 'failed'; message: string; canRetry: boolean }>;

/** The new coordinator becomes the conversation everywhere (account setting) and the voice target. */
function applyNovaReleve(result: NovaReleveResult): void {
  adoptNovaVoiceConversation(result.nouvelleSession);
  useVoiceTargetStore.getState().setPrimaryActionSessionId(result.nouvelleSession);
  if (getNovaPillSession() === result.ancienneSession) setNovaPillSession(result.nouvelleSession);
}

/** Known only from the state's `courante` (409 from another device): no summary to show. */
function bareSwitch(oldSessionId: string, newSessionId: string): NovaReleveResult {
  return {
    ancienneSession: oldSessionId,
    nouvelleSession: newSessionId,
    titre: null,
    resume: '',
    phrase: '',
    memoireAjoutes: [],
    enfants: [],
  };
}

async function askNova(sessionId: string, fetchImpl: typeof fetch | undefined): Promise<NovaReleveOutcome> {
  const { artefactsUrl } = getNovaAppPrefs();
  const failed = (message: string | null, canRetry: boolean): NovaReleveOutcome =>
    ({ kind: 'failed', message: message || t('nova.releve.failed'), canRetry });
  const response = await postNovaReleve({ artefactsUrl, sessionId, fetchImpl });
  if (response.kind === 'ok') return { kind: 'switched', result: response.result };

  if (response.kind === 'no_answer') {
    // Nova may have finished without the answer reaching us: its state says so.
    const state = await getNovaCoordinatriceState({ artefactsUrl, fetchImpl });
    if (state?.derniereReleve?.ancienneSession === sessionId) return { kind: 'switched', result: state.derniereReleve };
    return failed(null, true);
  }

  if (response.status === 409) {
    const state = await getNovaCoordinatriceState({ artefactsUrl, fetchImpl });
    if (state?.derniereReleve?.ancienneSession === sessionId) return { kind: 'switched', result: state.derniereReleve };
    if (state?.courante && state.courante !== sessionId) return { kind: 'switched', result: bareSwitch(sessionId, state.courante) };
    return failed(t('nova.releve.busy'), false);
  }
  if (response.status === 400 || response.status === 404) return failed(response.message, false);
  return failed(null, true);
}

/**
 * Asks Nova for a relève of the coordinator `sessionId` and, when it is done, switches the app to the
 * new coordinator. Voice is cut on the old session first, so no turn reaches it meanwhile.
 */
export async function runNovaReleve(params: Readonly<{
  sessionId: string;
  source: NovaReleveSource;
  fetchImpl?: typeof fetch;
}>): Promise<NovaReleveOutcome> {
  const sessionId = params.sessionId.trim();
  if (!sessionId || isNovaReleveRunning()) {
    return { kind: 'failed', message: t('nova.releve.busy'), canRetry: false };
  }
  useNovaReleveStore.setState({ sessionId });
  try {
    if (getNovaPillSession() === sessionId || useVoiceSessionStore.getState().sessionId === sessionId) {
      await voiceSessionManager.stop(sessionId).catch(() => {});
    }
    const outcome = await askNova(sessionId, params.fetchImpl);
    if (params.source === 'voice') {
      const line = outcome.kind === 'switched' ? outcome.result.phrase : t('nova.releve.failedSpoken');
      await speakNovaNotice(line).catch(() => {});
    }
    if (outcome.kind === 'switched') applyNovaReleve(outcome.result);
    return outcome;
  } finally {
    useNovaReleveStore.setState({ sessionId: null });
  }
}

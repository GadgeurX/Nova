import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildSystemSessionMetadataV1 } from '@happier-dev/protocol';
import { createStorageModuleStub } from '@/dev/testkit/mocks/storage';
import { installVoiceSessionBindingCommonModuleMocks } from '@/voice/sessionBinding/voiceSessionBindingTestHelpers';

/**
 * The relève from the app side: Nova (the PC) answers over HTTP (the fetch boundary); the app switches
 * the shared Nova conversation through the real voice-home owner.
 */
let state: any;
const machineSpawnNewSession = vi.fn();
const speakNovaNotice = vi.fn(async (_text: string) => {});
const stopVoice = vi.fn(async (_sessionId: string) => {});

installVoiceSessionBindingCommonModuleMocks({
  storage: () => createStorageModuleStub({ storage: { getState: () => state } }),
});

vi.mock('@/agents/registry/registryCore', () => ({ isAgentId: (value: unknown) => typeof value === 'string' && value.length > 0 }));
vi.mock('@/sync/domains/server/serverRuntime', () => ({ getActiveServerSnapshot: () => ({ serverId: 'server-1' }) }));
vi.mock('@/sync/ops/machines', () => ({
  machineSpawnNewSession: (...args: any[]) => machineSpawnNewSession(...args),
  machineSpawnNewSessionUntilResolved: (...args: any[]) => machineSpawnNewSession(...args),
  completeMachineSpawnAttemptCustody: vi.fn(async () => true),
}));
vi.mock('@/sync/sync', () => ({
  sync: {
    refreshSessions: vi.fn(async () => {}),
    patchSessionMetadataWithRetry: vi.fn(async (id: string, patch: (m: any) => any) => {
      state.sessions[id].metadata = patch(state.sessions[id].metadata ?? {});
    }),
    ensureSessionVisibleForMessageRoute: vi.fn(async () => {}),
    applySettings: (delta: any) => {
      state.settings = { ...state.settings, ...delta };
    },
  },
}));
vi.mock('@/utils/sessions/machineUtils', () => ({ isMachineOnline: () => true }));
// Audio and the voice adapters are device boundaries.
vi.mock('@/voice/local/localVoiceEngine', () => ({ speakNovaNotice: (text: string) => speakNovaNotice(text) }));
vi.mock('@/voice/session/voiceSession', () => ({ voiceSessionManager: { stop: (id: string) => stopVoice(id) } }));
// The native alert sheets.
const modal = vi.hoisted(() => ({ confirm: vi.fn(), alert: vi.fn(), show: vi.fn() }));
vi.mock('@/modal', () => ({ Modal: modal }));
vi.mock('./NovaReleveSummaryModal', () => ({ NovaReleveSummaryModal: () => null }));

const VOICE_HOME = 'C:\\Users\\romai\\assistant';

function sharedId(): string | undefined {
  return state.settings.voice.adapters.local_conversation.agent.voiceHomeConversationSessionId;
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

const RESULT = {
  ok: true,
  ancienneSession: 'nova-old',
  nouvelleSession: 'nova-new',
  titre: 'Nova du 2 décembre 2026',
  resume: '- un\n- deux\n- trois\n- quatre',
  phrase: 'C’est fait, je repars sur une session neuve.',
  memoire: { proposes: 1, ajoutes: [{ fichier: 'decisions.md', fait: 'Le bouton s’appelle Résumer et repartir.' }] },
  enfants: [{ id: 'child-1', titre: 'Build iOS', etat: 'en_cours' }],
  enfantsRattaches: 1,
  archivee: true,
  le: 1796249367552,
};

describe('runNovaReleve', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubEnv('EXPO_PUBLIC_NOVA_VOICE_DEFAULTS', '1');
    machineSpawnNewSession.mockReset();
    speakNovaNotice.mockClear();
    stopVoice.mockClear();
    state = {
      settings: {
        recentMachinePaths: [],
        voice: {
          providerId: 'local_conversation',
          adapters: {
            local_conversation: {
              conversationMode: 'agent',
              agent: { voiceHomeMachine: 'pc', voiceHomeDirectory: VOICE_HOME, voiceHomeConversationSessionId: 'nova-old' },
            },
          },
        },
      },
      machines: { pc: { id: 'pc', active: true, metadata: { host: 'PC' } } },
      sessions: {
        'nova-old': {
          id: 'nova-old', active: true, updatedAt: 1,
          metadata: { machineId: 'pc', path: VOICE_HOME, ...buildSystemSessionMetadataV1({ key: 'voice_conversation', hidden: true }) },
        },
        // Created and tagged by Nova during the relève.
        'nova-new': { id: 'nova-new', active: true, updatedAt: 2, metadata: { machineId: 'pc', path: VOICE_HOME, tag: 'nova-coordinateur' } },
      },
      getProjectForSession: () => null,
    };
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('asks Nova for the relève of the coordinator, then every next turn goes to the new session', async () => {
    const fetchImpl = vi.fn(async () => json(200, RESULT));
    const { runNovaReleve } = await import('./novaReleve');
    const { ensureNovaVoiceSession } = await import('@/voice/nova/novaVoiceSession');
    const { useVoiceTargetStore } = await import('@/voice/runtime/voiceTargetStore');
    await expect(ensureNovaVoiceSession()).resolves.toBe('nova-old');

    const outcome = await runNovaReleve({ sessionId: 'nova-old', source: 'text', fetchImpl: fetchImpl as any });

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://nova.tail9bf1b2.ts.net/aiguillage/v1/coordinatrice/relever');
    expect(init.method).toBe('POST');
    expect(JSON.parse(String(init.body))).toEqual({ session: 'nova-old' });
    expect(outcome).toMatchObject({ kind: 'switched', result: { nouvelleSession: 'nova-new', memoireAjoutes: [{ fichier: 'decisions.md' }] } });
    expect(sharedId()).toBe('nova-new');
    // The voice turns (Assistant vocal) and the voice target follow, without creating a session.
    await expect(ensureNovaVoiceSession()).resolves.toBe('nova-new');
    expect(useVoiceTargetStore.getState().primaryActionSessionId).toBe('nova-new');
    expect(machineSpawnNewSession).not.toHaveBeenCalled();
    expect(speakNovaNotice).not.toHaveBeenCalled();
  });

  it('a 502 keeps the old session, with a retry offered', async () => {
    const fetchImpl = vi.fn(async () => json(502, { error: 'résumé impossible' }));
    const { runNovaReleve } = await import('./novaReleve');
    const { ensureNovaVoiceSession } = await import('@/voice/nova/novaVoiceSession');

    const outcome = await runNovaReleve({ sessionId: 'nova-old', source: 'text', fetchImpl: fetchImpl as any });

    expect(outcome).toMatchObject({ kind: 'failed', canRetry: true });
    expect(sharedId()).toBe('nova-old');
    await expect(ensureNovaVoiceSession()).resolves.toBe('nova-old');
  });

  it('a 400 shows Nova’s message without a retry', async () => {
    const fetchImpl = vi.fn(async () => json(400, { error: 'pas une coordinatrice' }));
    const { runNovaReleve } = await import('./novaReleve');

    const outcome = await runNovaReleve({ sessionId: 'nova-old', source: 'text', fetchImpl: fetchImpl as any });

    expect(outcome).toEqual({ kind: 'failed', message: 'pas une coordinatrice', canRetry: false });
    expect(sharedId()).toBe('nova-old');
  });

  it('after a network cut, applies the relève Nova reports in its state', async () => {
    const fetchImpl = vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === 'POST') throw new TypeError('Network request failed');
      expect(url).toBe('https://nova.tail9bf1b2.ts.net/aiguillage/v1/coordinatrice');
      return json(200, { courante: 'nova-new', depuis: 1, releveEnCours: false, derniereReleve: RESULT });
    });
    const { runNovaReleve } = await import('./novaReleve');

    const outcome = await runNovaReleve({ sessionId: 'nova-old', source: 'text', fetchImpl: fetchImpl as any });

    expect(outcome).toMatchObject({ kind: 'switched', result: { nouvelleSession: 'nova-new' } });
    expect(sharedId()).toBe('nova-new');
  });

  it('after a network cut with no relève on Nova’s side, stays on the old session', async () => {
    const fetchImpl = vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method === 'POST') throw new TypeError('Network request failed');
      return json(200, { courante: 'nova-old', depuis: 1, releveEnCours: false, derniereReleve: null });
    });
    const { runNovaReleve } = await import('./novaReleve');

    await expect(runNovaReleve({ sessionId: 'nova-old', source: 'text', fetchImpl: fetchImpl as any }))
      .resolves.toMatchObject({ kind: 'failed', canRetry: true });
    expect(sharedId()).toBe('nova-old');
  });

  it('a 409 after another device already did it follows the current coordinator', async () => {
    const fetchImpl = vi.fn(async (_url: string, init?: RequestInit) => init?.method === 'POST'
      ? json(409, { error: 'relève déjà en cours' })
      : json(200, { courante: 'nova-new', depuis: 1, releveEnCours: false, derniereReleve: null }));
    const { runNovaReleve } = await import('./novaReleve');

    await expect(runNovaReleve({ sessionId: 'nova-old', source: 'text', fetchImpl: fetchImpl as any }))
      .resolves.toMatchObject({ kind: 'switched', result: { nouvelleSession: 'nova-new', resume: '' } });
    expect(sharedId()).toBe('nova-new');
  });

  it('one relève at a time: a second request while one runs does not reach Nova', async () => {
    let answer: (response: Response) => void = () => {};
    const fetchImpl = vi.fn(() => new Promise<Response>((resolve) => { answer = resolve; }));
    const { runNovaReleve, useNovaReleveStore } = await import('./novaReleve');

    const first = runNovaReleve({ sessionId: 'nova-old', source: 'text', fetchImpl: fetchImpl as any });
    await vi.waitFor(() => expect(fetchImpl).toHaveBeenCalledTimes(1));
    expect(useNovaReleveStore.getState().sessionId).toBe('nova-old');
    await expect(runNovaReleve({ sessionId: 'nova-old', source: 'voice', fetchImpl: fetchImpl as any }))
      .resolves.toMatchObject({ kind: 'failed', canRetry: false });
    answer(json(200, RESULT));
    await expect(first).resolves.toMatchObject({ kind: 'switched' });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(useNovaReleveStore.getState().sessionId).toBeNull();
  });

  it('voice: cuts the voice on the old session, says Nova’s sentence, then switches', async () => {
    const { setNovaPillSession, getNovaPillSession } = await import('@/voice/nova/novaSessionVoiceRoute');
    setNovaPillSession('nova-old');
    const fetchImpl = vi.fn(async () => json(200, RESULT));
    speakNovaNotice.mockImplementationOnce(async () => {
      // Said before the switch.
      expect(sharedId()).toBe('nova-old');
    });
    const { runNovaReleve } = await import('./novaReleve');

    await runNovaReleve({ sessionId: 'nova-old', source: 'voice', fetchImpl: fetchImpl as any });

    expect(stopVoice).toHaveBeenCalledWith('nova-old');
    expect(stopVoice.mock.invocationCallOrder[0]).toBeLessThan(fetchImpl.mock.invocationCallOrder[0]);
    expect(speakNovaNotice).toHaveBeenCalledWith(RESULT.phrase);
    expect(sharedId()).toBe('nova-new');
    expect(getNovaPillSession()).toBe('nova-new');
  });
});

describe('startNovaReleveFlow', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubEnv('EXPO_PUBLIC_NOVA_VOICE_DEFAULTS', '1');
    modal.confirm.mockReset();
    modal.alert.mockReset();
    modal.show.mockReset();
    state.settings.voice.adapters.local_conversation.agent.voiceHomeConversationSessionId = 'nova-old';
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('Annuler calls nothing', async () => {
    modal.confirm.mockResolvedValue(false);
    const fetchImpl = vi.fn();
    const { startNovaReleveFlow } = await import('./startNovaReleveFlow');

    await startNovaReleveFlow({ sessionId: 'nova-old', source: 'text', fetchImpl: fetchImpl as any });

    expect(modal.confirm).toHaveBeenCalledTimes(1);
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(sharedId()).toBe('nova-old');
  });

  it('Confirmer asks Nova for this conversation, moves the screen, then shows the summary', async () => {
    modal.confirm.mockResolvedValue(true);
    const fetchImpl = vi.fn(async () => json(200, RESULT));
    const onSwitched = vi.fn();
    const { startNovaReleveFlow } = await import('./startNovaReleveFlow');

    await startNovaReleveFlow({ sessionId: 'nova-old', source: 'text', onSwitched, fetchImpl: fetchImpl as any });

    expect(JSON.parse(String((fetchImpl.mock.calls[0] as unknown as [string, RequestInit])[1].body))).toEqual({ session: 'nova-old' });
    expect(onSwitched).toHaveBeenCalledWith(expect.objectContaining({ ancienneSession: 'nova-old', nouvelleSession: 'nova-new' }));
    expect(modal.show).toHaveBeenCalledWith(expect.objectContaining({ props: { result: expect.objectContaining({ resume: RESULT.resume }) } }));
    expect(modal.alert).not.toHaveBeenCalled();
  });

  it('a 502 offers Réessayer, which asks Nova again', async () => {
    modal.confirm.mockResolvedValue(true);
    const fetchImpl = vi.fn()
      .mockResolvedValueOnce(json(502, { error: 'résumé impossible' }))
      .mockResolvedValueOnce(json(200, RESULT));
    const { startNovaReleveFlow } = await import('./startNovaReleveFlow');

    await startNovaReleveFlow({ sessionId: 'nova-old', source: 'text', fetchImpl: fetchImpl as any });
    expect(sharedId()).toBe('nova-old');
    const buttons = modal.alert.mock.calls[0]?.[2] as Array<{ style?: string; onPress?: () => void }>;
    buttons.find((button) => button.style !== 'cancel')?.onPress?.();

    await vi.waitFor(() => expect(sharedId()).toBe('nova-new'));
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });
});

import { beforeEach, describe, expect, it, vi } from 'vitest';

const startNovaAppleSpeech = vi.fn();
const submitMessage = vi.fn(async () => ({ localId: 'm1' }));
const stopLocalVoiceSession = vi.fn(async () => undefined);
const resumePill = vi.fn(async () => undefined);
const pauseNovaPillListening = vi.fn(async (sessionId: string) => (sessionId === 'nova' ? resumePill : null));
let localVoiceSessionId: string | null = null;

vi.mock('./fred/novaAppleSpeech', () => ({
  isNovaAppleSpeechAvailable: async () => true,
  isNovaAppleSpeechSelected: () => true,
  novaSpeechDiag: () => {},
  startNovaAppleSpeech: (params: unknown) => startNovaAppleSpeech(params),
}));
vi.mock('@/sync/sync', () => ({ sync: { submitMessage: (...args: unknown[]) => submitMessage(...(args as [])) } }));
vi.mock('@/sync/domains/state/storage', () => ({ storage: { getState: () => ({ settings: {} }) } }));
vi.mock('@/voice/local/localVoiceSettings', () => ({
  resolveLocalVoiceAdapterSettings: () => ({ config: { tts: { autoSpeakReplies: false } } }),
}));
vi.mock('@/voice/local/localVoiceState', () => ({ getLocalVoiceState: () => ({ sessionId: localVoiceSessionId }) }));
vi.mock('@/voice/local/localVoiceEngine', () => ({
  stopLocalVoiceSession: () => stopLocalVoiceSession(),
  pauseNovaPillListening: (sessionId: string) => pauseNovaPillListening(sessionId),
}));
vi.mock('@/voice/output/speakAssistantText', () => ({ speakAssistantText: vi.fn(async () => true) }));
vi.mock('@/voice/runtime/waitForNextAssistantTextMessage', () => ({
  captureSessionTurnBaseline: () => ({}),
  waitForTurnFinalAssistantText: async () => null,
}));
vi.mock('./novaLiveTranscript', () => ({ setNovaLiveTranscript: vi.fn(), clearNovaLiveTranscript: vi.fn() }));

describe('novaSessionDictation', () => {
  beforeEach(() => {
    vi.stubEnv('EXPO_PUBLIC_NOVA_VOICE_DEFAULTS', '1');
    startNovaAppleSpeech.mockReset();
    submitMessage.mockClear();
    stopLocalVoiceSession.mockClear();
    resumePill.mockClear();
    pauseNovaPillListening.mockClear();
    localVoiceSessionId = null;
  });

  it('sends one dictation once, then the session mic is off and the voice assistant stays off', async () => {
    let callbacks: { onFinal: (text: string) => void } | null = null;
    startNovaAppleSpeech.mockImplementation(async (params: any) => {
      callbacks = params;
      return { finish: vi.fn(), cancel: vi.fn() };
    });
    const { toggleNovaSessionDictation, getNovaSessionDictationState } = await import('./novaSessionDictation');

    await toggleNovaSessionDictation('s1');
    expect(getNovaSessionDictationState()).toEqual({ sessionId: 's1', phase: 'listening' });

    callbacks!.onFinal('Il fait quel temps aujourd’hui ?');
    callbacks!.onFinal('Il fait quel temps aujourd’hui ?');
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(submitMessage).toHaveBeenCalledTimes(1);
    expect(startNovaAppleSpeech).toHaveBeenCalledTimes(1);
    expect(getNovaSessionDictationState()).toEqual({ sessionId: null, phase: 'idle' });
    expect(stopLocalVoiceSession).not.toHaveBeenCalled();
  });

  it('shows the microphone as on only while it listens, not while the reply is awaited', async () => {
    let callbacks: { onFinal: (text: string) => void } | null = null;
    let releaseSend: () => void = () => {};
    submitMessage.mockImplementationOnce(() => new Promise((resolve) => { releaseSend = () => resolve({ localId: 'm2' }); }) as any);
    startNovaAppleSpeech.mockImplementation(async (params: any) => {
      callbacks = params;
      return { finish: vi.fn(), cancel: vi.fn() };
    });
    const { toggleNovaSessionDictation, getNovaSessionDictationState } = await import('./novaSessionDictation');
    await toggleNovaSessionDictation('s2');
    expect(getNovaSessionDictationState().phase).toBe('listening');
    callbacks!.onFinal('Quelle heure est-il ?');
    await Promise.resolve();
    expect(getNovaSessionDictationState().phase).not.toBe('listening');
    releaseSend();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(getNovaSessionDictationState().phase).toBe('idle');
  });

  it('a press right after the sentence was sent turns it off and never reopens the microphone', async () => {
    let callbacks: { onFinal: (text: string) => void } | null = null;
    submitMessage.mockImplementationOnce(() => new Promise(() => {}) as any);
    startNovaAppleSpeech.mockImplementation(async (params: any) => {
      callbacks = params;
      return { finish: vi.fn(), cancel: vi.fn() };
    });
    const { toggleNovaSessionDictation, getNovaSessionDictationState } = await import('./novaSessionDictation');
    await toggleNovaSessionDictation('s3');
    callbacks!.onFinal('Quelle heure est-il ?');
    await Promise.resolve();
    await toggleNovaSessionDictation('s3');
    expect(startNovaAppleSpeech).toHaveBeenCalledTimes(1);
    expect(getNovaSessionDictationState()).toEqual({ sessionId: null, phase: 'idle' });
  });

  it('sends a sentence the ambient listening addressed to Nova once, without opening the microphone', async () => {
    const { sendNovaAmbientTurn, getNovaSessionDictationState } = await import('./novaSessionDictation');
    await sendNovaAmbientTurn('nova', 'Quel temps fera-t-il demain ?');
    expect(startNovaAppleSpeech).not.toHaveBeenCalled();
    expect(submitMessage).toHaveBeenCalledTimes(1);
    expect((submitMessage.mock.calls[0] as unknown[])[0]).toBe('nova');
    expect(getNovaSessionDictationState()).toEqual({ sessionId: null, phase: 'idle' });
  });

  it('never sends an ambient sentence over a dictation that is listening', async () => {
    startNovaAppleSpeech.mockImplementation(async () => ({ finish: vi.fn(), cancel: vi.fn() }));
    const { sendNovaAmbientTurn, toggleNovaSessionDictation, stopNovaSessionDictation } = await import('./novaSessionDictation');
    await toggleNovaSessionDictation('nova');
    await sendNovaAmbientTurn('nova', 'Quel temps fera-t-il demain ?');
    expect(submitMessage).not.toHaveBeenCalled();
    stopNovaSessionDictation();
  });

  it('ends a running voice assistant before using the microphone', async () => {
    localVoiceSessionId = '__voice_agent__';
    startNovaAppleSpeech.mockImplementation(async () => ({ finish: vi.fn(), cancel: vi.fn() }));
    const { toggleNovaSessionDictation, stopNovaSessionDictation } = await import('./novaSessionDictation');
    await toggleNovaSessionDictation('s1');
    expect(stopLocalVoiceSession).toHaveBeenCalledTimes(1);
    stopNovaSessionDictation();
  });

  it("in the Nova session itself, pauses the voice assistant instead of ending it, and resumes it after", async () => {
    localVoiceSessionId = 'nova';
    let callbacks: { onFinal: (text: string) => void } | null = null;
    startNovaAppleSpeech.mockImplementation(async (params: any) => {
      callbacks = params;
      return { finish: vi.fn(), cancel: vi.fn() };
    });
    const { toggleNovaSessionDictation, getNovaSessionDictationState } = await import('./novaSessionDictation');
    await toggleNovaSessionDictation('nova');
    expect(stopLocalVoiceSession).not.toHaveBeenCalled();
    expect(resumePill).not.toHaveBeenCalled();

    callbacks!.onFinal('Quelle heure est-il ?');
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(submitMessage).toHaveBeenCalledTimes(1);
    expect(getNovaSessionDictationState()).toEqual({ sessionId: null, phase: 'idle' });
    expect(resumePill).toHaveBeenCalledTimes(1);
  });

  it('an edit of the dictated text cancels the automatic send: microphone off, nothing sent', async () => {
    let callbacks: { onFinal: (text: string) => void } | null = null;
    const cancel = vi.fn();
    startNovaAppleSpeech.mockImplementation(async (params: any) => {
      callbacks = params;
      return { finish: vi.fn(), cancel };
    });
    const { toggleNovaSessionDictation, getNovaSessionDictationState, cancelNovaSessionDictationAutoSend } = await import('./novaSessionDictation');
    await toggleNovaSessionDictation('s4');
    cancelNovaSessionDictationAutoSend('s4', 30);
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(getNovaSessionDictationState()).toEqual({ sessionId: null, phase: 'idle' });
    callbacks!.onFinal('texte reconnu après coup');
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(submitMessage).not.toHaveBeenCalled();
  });

  it('a manual send during the dictation is the only send: a late final result is ignored', async () => {
    let callbacks: { onFinal: (text: string) => void; onPartial: (text: string) => void } | null = null;
    const cancel = vi.fn();
    startNovaAppleSpeech.mockImplementation(async (params: any) => {
      callbacks = params;
      return { finish: vi.fn(), cancel };
    });
    const { toggleNovaSessionDictation, getNovaSessionDictationState, markNovaSessionDictationSentManually } = await import('./novaSessionDictation');
    await toggleNovaSessionDictation('s5');
    callbacks!.onPartial('il fait quel temps');
    markNovaSessionDictationSentManually('s5');
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(getNovaSessionDictationState()).toEqual({ sessionId: null, phase: 'idle' });
    callbacks!.onFinal('il fait quel temps demain');
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(submitMessage).not.toHaveBeenCalled();
  });
});

import { buildScopedSessionRouteHref } from '@/hooks/session/sessionRouteServerScope';
import { getActiveServerSnapshot } from '@/sync/domains/server/serverRuntime';
import { resolveSessionOrganizationMutationScope } from '@/sync/domains/session/organization/mutationScope';
import { storage } from '@/sync/domains/state/storage';
import type { Machine, Session } from '@/sync/domains/state/storageTypes';
import { sessionRename } from '@/sync/ops/sessions';
import { setSessionTagLabels } from '@/sync/ops/sessionOrganization';
import { sync } from '@/sync/sync';
import { resolveLocalVoiceAdapterSettings } from '@/voice/local/localVoiceSettings';
import { selectNovaSpokenText, withNovaSpokenLineInstruction } from '@/voice/nova/novaSpokenSummary';
import { getNovaVoicePrefs } from '@/voice/nova/novaVoicePrefs';
import { speakAssistantText } from '@/voice/output/speakAssistantText';
import { resolveVoiceNetworkTimeoutMs } from '@/voice/runtime/fetchWithTimeout';
import { localVoicePlaybackController } from '@/voice/runtime/VoicePlaybackController';
import {
  captureSessionTurnBaseline,
  waitForTurnFinalAssistantText,
  type SessionTurnBaseline,
} from '@/voice/runtime/waitForNextAssistantTextMessage';
import { spawnSessionForVoiceTool } from '@/voice/tools/actionImpl/spawnSession';

import { getNovaAppPrefs, novaStorage } from './novaAppPrefs';
import {
  findNovaCoordinatorSession,
  localDayKey,
  NOVA_COORDINATOR_TAG,
  novaCoordinatorTitle,
  resolveNovaCoordinatorMachine,
  type NovaCoordinatorRecord,
} from './novaCoordinator';

const RECORD_KEY = 'nova-coordinator-session-v1';

export class NovaCoordinatorError extends Error {
  constructor(readonly code: string) {
    super(code);
    this.name = 'NovaCoordinatorError';
  }
}

function readRecord(): NovaCoordinatorRecord | null {
  try {
    const raw = novaStorage()?.getString(RECORD_KEY);
    const parsed = raw ? (JSON.parse(raw) as Partial<NovaCoordinatorRecord>) : null;
    return parsed && typeof parsed.sessionId === 'string' && typeof parsed.day === 'string'
      ? { sessionId: parsed.sessionId, day: parsed.day }
      : null;
  } catch {
    return null;
  }
}

function writeRecord(record: NovaCoordinatorRecord): void {
  try {
    novaStorage()?.set(RECORD_KEY, JSON.stringify(record));
  } catch {
    // The folder and date search still finds the session.
  }
}

/** The coordinator session id this device last used (for showing its reply on the home screen). */
export function getRecordedNovaCoordinatorSessionId(): string | null {
  return readRecord()?.sessionId ?? null;
}

export function novaSessionHref(sessionId: string): string {
  return buildScopedSessionRouteHref({ sessionId, serverId: getActiveServerSnapshot().serverId ?? null });
}

function findTodaysCoordinator(now: Date): { session: Session | null; machine: Machine } {
  const prefs = getNovaAppPrefs();
  const state = storage.getState();
  const machine = resolveNovaCoordinatorMachine(prefs.coordinatorMachine, Object.values(state.machines) as Machine[]);
  if (!machine) throw new NovaCoordinatorError('coordinator_machine_not_found');
  const session = findNovaCoordinatorSession({
    sessions: Object.values(state.sessions) as Session[],
    machineId: machine.id,
    directory: prefs.coordinatorDirectory,
    dailyRenewal: prefs.dailyRenewal,
    now,
    record: readRecord(),
  });
  return { session, machine };
}

/** Creates the day's coordinator session with Happier's spawn path, then names and tags it. */
async function createCoordinator(machine: Machine, now: Date): Promise<string> {
  const prefs = getNovaAppPrefs();
  // An ordinary Claude Code session: it answers anything (weather, music, errands) and delegates
  // project work through the tools the PC gives it.
  const result = await spawnSessionForVoiceTool({
    machineId: machine.id,
    directory: prefs.coordinatorDirectory,
    backendTarget: { kind: 'builtInAgent', agentId: 'claude' },
  });
  const record = result && typeof result === 'object' ? (result as Record<string, unknown>) : null;
  if (record?.type !== 'success' || typeof record.sessionId !== 'string' || !record.sessionId) {
    throw new NovaCoordinatorError(typeof record?.errorCode === 'string' ? record.errorCode : 'spawn_failed');
  }
  const sessionId = record.sessionId;
  const serverId = getActiveServerSnapshot().serverId ?? null;
  await sessionRename(sessionId, novaCoordinatorTitle(now), { serverId }).catch(() => undefined);
  try {
    const scope = await resolveSessionOrganizationMutationScope(serverId);
    if (scope.ok) await setSessionTagLabels({ ...scope.scope, sessionId, tags: [NOVA_COORDINATOR_TAG] });
  } catch {
    // The tag only helps finding the session in the list.
  }
  return sessionId;
}

let coordinatorInFlight: Promise<Readonly<{ sessionId: string; created: boolean }>> | null = null;

/**
 * Today's coordinator, created only when it really does not exist: the session list may not be
 * hydrated yet (fresh install, app just opened), so it is refreshed once before creating, and two
 * quick sends share the same lookup instead of each spawning a session.
 */
function resolveTodaysCoordinator(now: Date): Promise<Readonly<{ sessionId: string; created: boolean }>> {
  if (coordinatorInFlight) return coordinatorInFlight;
  coordinatorInFlight = (async () => {
    let found = findTodaysCoordinator(now);
    if (!found.session) {
      await sync.refreshSessions({ awaitSessionListHydration: true }).catch(() => undefined);
      found = findTodaysCoordinator(now);
    }
    if (found.session) return { sessionId: found.session.id, created: false };
    return { sessionId: await createCoordinator(found.machine, now), created: true };
  })().finally(() => {
    coordinatorInFlight = null;
  });
  return coordinatorInFlight;
}

export type NovaCoordinatorSend = Readonly<{
  sessionId: string;
  created: boolean;
  baseline: SessionTurnBaseline;
  submittedUserLocalId: string | undefined;
}>;

/**
 * Sends `text` to today's coordinator session, creating it first when needed. A voice message
 * carries the spoken-line instruction (hidden from the transcript) unless reading is not summary.
 */
export async function sendToNovaCoordinator(params: Readonly<{ text: string; fromVoice: boolean; now?: Date }>): Promise<NovaCoordinatorSend> {
  const text = params.text.trim();
  if (!text) throw new NovaCoordinatorError('empty_message');
  const now = params.now ?? new Date();
  const { sessionId, created } = await resolveTodaysCoordinator(now);
  writeRecord({ sessionId, day: localDayKey(now) });

  sync.onSessionVisible(sessionId);
  const baseline = captureSessionTurnBaseline(sessionId);
  const message = params.fromVoice && getNovaVoicePrefs().speechMode === 'summary'
    ? withNovaSpokenLineInstruction(text)
    : { text, displayText: undefined };
  const submission = await sync.submitMessage(sessionId, message.text, message.displayText, undefined, {
    callerSurface: params.fromVoice ? 'voice_turn' : 'sync_submit_message',
    forceImmediate: true,
  });
  return { sessionId, created, baseline, submittedUserLocalId: submission?.localId };
}

/** Voice: waits for the end of the coordinator's turn and says its spoken line. */
export async function speakNovaCoordinatorReply(send: NovaCoordinatorSend, signal?: AbortSignal): Promise<void> {
  const mode = getNovaVoicePrefs().speechMode;
  if (mode === 'off') return;
  const reply = await waitForTurnFinalAssistantText({
    sessionId: send.sessionId,
    baseline: send.baseline,
    signal,
    submittedUserLocalId: send.submittedUserLocalId,
  });
  if (!reply || signal?.aborted) return;
  const settings = storage.getState().settings as any;
  const { config } = resolveLocalVoiceAdapterSettings(settings);
  await speakAssistantText({
    text: mode === 'summary' ? selectNovaSpokenText(reply) : reply,
    settings,
    networkTimeoutMs: resolveVoiceNetworkTimeoutMs(config?.networkTimeoutMs, 15_000),
    registerPlaybackStopper: localVoicePlaybackController.registerStopper,
    onSpeaking: () => {},
  });
}

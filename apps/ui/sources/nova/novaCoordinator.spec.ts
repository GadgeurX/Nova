import { describe, expect, it } from 'vitest';

import type { Machine, Session } from '@/sync/domains/state/storageTypes';

import {
  findNovaCoordinatorSession,
  localDayKey,
  normalizeNovaPath,
  novaCoordinatorTitle,
  resolveNovaCoordinatorMachine,
} from './novaCoordinator';
import { parseNovaAppPrefs } from './novaAppPrefs';
import { lastNovaReplyText } from './novaReply';
import type { Message } from '@/sync/domains/messages/messageTypes';

function machine(id: string, host: string, active: boolean, extra: Partial<Machine> = {}): Machine {
  return {
    id, seq: 0, createdAt: 0, updatedAt: 0, active, activeAt: 0,
    metadata: { host, platform: 'win32', happyCliVersion: '1', happyHomeDir: '', homeDir: '' },
    metadataVersion: 0, daemonState: null, daemonStateVersion: 0, ...extra,
  };
}

function session(id: string, machineId: string, path: string, createdAt: Date, extra: Partial<Session> = {}): Session {
  return {
    id, seq: 0, createdAt: createdAt.getTime(), updatedAt: createdAt.getTime(), active: true, activeAt: 0,
    metadata: { path, host: 'pc', machineId },
    ...extra,
  } as Session;
}

const now = new Date(2026, 10, 29, 10, 0);
const yesterday = new Date(2026, 10, 28, 22, 0);

describe('Nova session of the day', () => {
  it('finds the coordinator machine by host name, preferring an online one, ignoring replaced machines', () => {
    const machines = [
      machine('old', 'DESKTOP-RNU4KGO', true, { replacedByMachineId: 'pc' }),
      machine('pc-off', 'desktop-rnu4kgo', false),
      machine('pc', 'DESKTOP-RNU4KGO', true),
    ];
    expect(resolveNovaCoordinatorMachine('DESKTOP-RNU4KGO', machines)?.id).toBe('pc');
    expect(resolveNovaCoordinatorMachine('pc-off', machines)?.id).toBe('pc-off');
    expect(resolveNovaCoordinatorMachine('inconnue', machines)).toBeNull();
  });

  it('matches Windows folders whatever the case and separators', () => {
    expect(normalizeNovaPath('C:\\Users\\romai\\assistant\\')).toBe(normalizeNovaPath('c:/users/romai/Assistant'));
    expect(normalizeNovaPath('/home/r/Projet')).not.toBe(normalizeNovaPath('/home/r/projet'));
  });

  it("reuses today's session in the folder and asks for a new one the next day", () => {
    const sessions = [
      session('hier', 'pc', 'C:\\Users\\romai\\assistant', yesterday),
      session('autre', 'pc', 'C:\\Users\\romai\\lexium', now),
      session('archivee', 'pc', 'C:\\Users\\romai\\assistant', now, { archivedAt: 1 }),
    ];
    const base = { machineId: 'pc', directory: 'C:\\Users\\romai\\assistant', now, record: null };
    expect(findNovaCoordinatorSession({ ...base, sessions, dailyRenewal: true })).toBeNull();
    expect(findNovaCoordinatorSession({ ...base, sessions, dailyRenewal: false })?.id).toBe('hier');
    const today = [...sessions, session('aujourdhui', 'pc', 'c:/users/romai/assistant', now)];
    expect(findNovaCoordinatorSession({ ...base, sessions: today, dailyRenewal: true })?.id).toBe('aujourdhui');
  });

  it('prefers the session this device created when several match', () => {
    const sessions = [
      session('a', 'pc', 'C:\\Users\\romai\\assistant', new Date(2026, 10, 29, 9)),
      session('b', 'pc', 'C:\\Users\\romai\\assistant', new Date(2026, 10, 29, 11)),
    ];
    const params = { sessions, machineId: 'pc', directory: 'C:\\Users\\romai\\assistant', dailyRenewal: true, now };
    expect(findNovaCoordinatorSession({ ...params, record: null })?.id).toBe('b');
    expect(findNovaCoordinatorSession({ ...params, record: { sessionId: 'a', day: localDayKey(now) } })?.id).toBe('a');
  });

  it('titles the session with the date', () => {
    expect(novaCoordinatorTitle(now)).toBe('Nova du 29 novembre 2026');
  });

  it('defaults to the PC and the assistant folder', () => {
    expect(parseNovaAppPrefs(null)).toMatchObject({
      coordinatorMachine: 'DESKTOP-RNU4KGO',
      coordinatorDirectory: 'C:\\Users\\romai\\assistant',
      dailyRenewal: true,
    });
    expect(parseNovaAppPrefs({ artefactsUrl: 'ftp://x' }).artefactsUrl).toBe('https://nova.tail9bf1b2.ts.net/artefacts/');
  });

  it('shows the last reply, and nothing while the new question waits for one', () => {
    const agent = (text: string, extra: object = {}) => ({ kind: 'agent-text', id: text, localId: null, createdAt: 0, text, ...extra }) as unknown as Message;
    const user = { kind: 'user-text', id: 'u', localId: 'u', createdAt: 0, text: 'q' } as unknown as Message;
    expect(lastNovaReplyText([user, agent('réponse'), agent('pensée', { isThinking: true })])).toBe('réponse');
    expect(lastNovaReplyText([agent('ancienne'), user])).toBeNull();
  });
});

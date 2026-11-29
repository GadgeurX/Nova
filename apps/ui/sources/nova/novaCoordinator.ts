import type { Machine, Session } from '@/sync/domains/state/storageTypes';

/**
 * Nova: "the Nova session of the day". The Ask Nova bar talks to one ordinary Happier session on
 * the coordinator machine and folder (a Claude Code session that delegates to project sessions).
 * This module holds the pure decisions: which machine, which existing session, which title.
 */
export const NOVA_COORDINATOR_TAG = 'nova-coordinateur';

export function localDayKey(now: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export function novaCoordinatorTitle(now: Date): string {
  const date = now.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
  return `Nova du ${date}`;
}

function isUsableMachine(machine: Machine): boolean {
  return !machine.revokedAt && !machine.replacedByMachineId;
}

/** The configured value may be a machine id, a host name or a display name (case ignored). */
export function resolveNovaCoordinatorMachine(configured: string, machines: readonly Machine[]): Machine | null {
  const wanted = configured.trim().toLowerCase();
  if (!wanted) return null;
  const usable = machines.filter(isUsableMachine);
  const byId = usable.find((machine) => machine.id.toLowerCase() === wanted);
  if (byId) return byId;
  const byName = usable.filter((machine) =>
    machine.metadata?.host?.toLowerCase() === wanted || machine.metadata?.displayName?.toLowerCase() === wanted);
  return byName.find((machine) => machine.active) ?? byName[0] ?? null;
}

/** Windows paths compare without case and with either separator; trailing separators never count. */
export function normalizeNovaPath(path: string): string {
  const trimmed = path.trim().replace(/[\\/]+$/u, '');
  const windows = /^[a-z]:/iu.test(trimmed) || trimmed.includes('\\');
  const slashes = trimmed.replace(/\\/gu, '/');
  return windows ? slashes.toLowerCase() : slashes;
}

export type NovaCoordinatorRecord = Readonly<{ sessionId: string; day: string }>;

/**
 * The coordinator session to talk to, or null when one must be created. With daily renewal only a
 * session created today counts. The session this device created is preferred; otherwise the most
 * recent match (for example one created from the other device) is used.
 */
export function findNovaCoordinatorSession(params: Readonly<{
  sessions: readonly Session[];
  machineId: string;
  directory: string;
  dailyRenewal: boolean;
  now: Date;
  record: NovaCoordinatorRecord | null;
}>): Session | null {
  const today = localDayKey(params.now);
  const directory = normalizeNovaPath(params.directory);
  const candidates = params.sessions.filter((session) =>
    !session.archivedAt
    && session.metadata?.machineId === params.machineId
    && normalizeNovaPath(session.metadata?.path ?? '') === directory
    && (!params.dailyRenewal || localDayKey(new Date(session.createdAt)) === today));
  if (candidates.length === 0) return null;
  const recorded = params.record ? candidates.find((session) => session.id === params.record!.sessionId) : undefined;
  if (recorded) return recorded;
  return [...candidates].sort((a, b) => b.createdAt - a.createdAt)[0] ?? null;
}

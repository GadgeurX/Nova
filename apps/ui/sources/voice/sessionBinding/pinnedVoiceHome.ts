import { normalizeNonEmptyString } from '@/voice/shared/normalizeNonEmptyString';

/**
 * The voice home pinned in the settings (`agent.voiceHomeDirectory`, an absolute folder, on
 * `agent.voiceHomeMachine`, a machine id, host or display name; the fixed target machine when empty).
 * Null when no folder is configured: the voice home is then `<happyHomeDir>/<voiceHomeSubdirName>`.
 */
export function readPinnedVoiceHome(settings: any): Readonly<{ machine: string; directory: string }> | null {
  const agentCfg: any = settings?.voice?.adapters?.local_conversation?.agent ?? {};
  const directory = normalizeNonEmptyString(agentCfg?.voiceHomeDirectory);
  if (!directory) return null;
  const machine = normalizeNonEmptyString(agentCfg?.voiceHomeMachine)
    ?? (agentCfg?.machineTargetMode === 'fixed' ? normalizeNonEmptyString(agentCfg?.machineTargetId) : null);
  return machine ? { machine, directory } : null;
}

